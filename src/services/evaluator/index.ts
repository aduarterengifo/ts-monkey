import { Context, Effect, Layer, Match, Result, Schema } from "effect";
import type { KennethParseError } from "@/errors/kenneth/parse";
import type { IndexExp } from "@/schemas/nodes/exps";
import type { ArrayExp } from "@/schemas/nodes/exps/array";
import { CallExp } from "@/schemas/nodes/exps/call";
import type { DiffExp } from "@/schemas/nodes/exps/diff";
import { FuncExp } from "@/schemas/nodes/exps/function";
import { IdentExp, IdentExpEq } from "@/schemas/nodes/exps/ident";
import type { IfExp } from "@/schemas/nodes/exps/if";
import { OpInfixExp } from "@/schemas/nodes/exps/infix";
import { nativeToIntExp } from "@/schemas/nodes/exps/int";
import type { Exp } from "@/schemas/nodes/exps/union";
import type { Program } from "@/schemas/nodes/program";
import type { BlockStmt } from "@/schemas/nodes/stmts/block";
import type { Stmt } from "@/schemas/nodes/stmts/union";
import { type KNode, matchKnode, nodeString } from "@/schemas/nodes/union";
import { ArrayObj } from "@/schemas/objs/array";
import { FALSE, nativeBoolToObjectBool, TRUE } from "@/schemas/objs/bool";
import { BuiltInDiffObj, BuiltInObj } from "@/schemas/objs/built-in";
import { CallObj } from "@/schemas/objs/call";
import { FunctionObj } from "@/schemas/objs/function";
import { IdentObj } from "@/schemas/objs/ident";
import { InfixObj } from "@/schemas/objs/infix";
import { IntegerObj } from "@/schemas/objs/int";
import { NULL } from "@/schemas/objs/null";
import { ReturnObj } from "@/schemas/objs/return";
import { StringObj } from "@/schemas/objs/string";
import type { Obj } from "@/schemas/objs/union";
import { PolynomialObj } from "@/schemas/objs/unions/polynomials";
import type { PrefixOperator } from "@/schemas/prefix-operator";
import { fnTokenSchema } from "@/schemas/token/function-literal";
import type { Token } from "@/schemas/token/unions/all";
import { TokenType } from "@/schemas/token-types/union";
import { KennethEvalError } from "../../errors/kenneth/eval";
import type { InfixOperator } from "../../schemas/infix-operator";
import { diffPolynomial } from "../diff/obj";
import {
	isErrorObj,
	isIdentObj,
	isInfixObj,
	isIntegerObj,
	isReturnObj,
	isStringObj,
} from "../object";
import { builtInFnMap } from "../object/builtins";
import {
	createEnvironment,
	Environment,
	get,
	set,
} from "../object/environment";
import { Parser } from "../parser";
import {
	OPERATOR_TO_FUNCTION_MAP,
	STRING_OPERATOR_TO_FUNCTION_MAP,
} from "./constants";

const isContaminatedExpression: (
	exp: Exp,
	contaminatedIdents: readonly IdentExp[],
) => boolean = Match.fn(
	(exp: Exp, _contaminatedIdents: readonly IdentExp[]) => exp,
).pipe(
	Match.tag("IdentExp", (ident, _exp, contaminatedIdents) =>
		contaminatedIdents.some((id) => IdentExpEq(id, ident)),
	),
	Match.tag(
		"InfixExp",
		({ left, right }, _exp, contaminatedIdents) =>
			isContaminatedExpression(left, contaminatedIdents) ||
			isContaminatedExpression(right, contaminatedIdents),
	),
	Match.tag("PrefixExp", ({ right }, _exp, contaminatedIdents) =>
		isContaminatedExpression(right, contaminatedIdents),
	),
	Match.tag("CallExp", ({ args }, _exp, contaminatedIdents) =>
		args.some((arg) => isContaminatedExpression(arg, contaminatedIdents)),
	),
	Match.orElse(() => false),
);

// this error is what we pay for!!!
const nodeEvalMatch = (env: Environment) =>
	matchKnode({
		Program: ({ statements }) =>
			evalProgram(statements, env).pipe(Effect.map(unwrapReturnvalue)),
		IdentExp: (ident) =>
			Effect.gen(function* () {
				if (env.idents.some((id) => IdentExpEq(id, ident))) {
					return yield* Effect.succeed(IdentObj.make({ identExp: ident }));
				}
				return yield* evalIdentExpression(ident, env);
			}),
		LetStmt: ({ value, name }) =>
			Effect.gen(function* () {
				const val = yield* Eval(value)(env);
				set(env)(name.value, val);
				return NULL;
			}),
		ReturnStmt: ({ value }) =>
			Eval(value)(env).pipe(
				Effect.map((obj) => ReturnObj.make({ value: obj })),
			),
		ExpStmt: ({ expression }) => Eval(expression)(env),
		IntExp: ({ value }) => Effect.succeed(IntegerObj.make({ value })),
		PrefixExp: ({ operator, right }) =>
			Eval(right)(env).pipe(
				Effect.flatMap((r) => evalPrefixExpression(operator)(r)),
			),
		InfixExp: ({ left, operator, right }) =>
			Effect.all([Eval(left)(env), Eval(right)(env)]).pipe(
				Effect.flatMap(([leftVal, rightVal]) =>
					evalInfixExpression(operator)(leftVal)(rightVal),
				),
			),
		BoolExp: ({ value }) => Effect.succeed(nativeBoolToObjectBool(value)),
		IfExp: (ie) => evalIfExpression(ie, env),
		BlockStmt: (stmt) => evalBlockStatement(stmt, env),
		FuncExp: ({ parameters, body }) =>
			Effect.succeed(FunctionObj.make({ params: parameters, body, env })),
		CallExp: ({ fn, args }) =>
			Effect.all([Eval(fn)(env), evalExpressions(args, env)]).pipe(
				Effect.flatMap(([fnEval, argsEval]) =>
					Schema.decodeUnknownEffect(Schema.Union([FunctionObj, BuiltInObj]))(
						fnEval,
					).pipe(
						Effect.flatMap((obj) =>
							Effect.gen(function* () {
								const identoverlap = args.some((arg) =>
									isContaminatedExpression(arg, env.idents),
								);

								const either =
									Schema.decodeUnknownResult(BuiltInDiffObj)(fnEval);

								return yield* Result.isSuccess(either) && identoverlap
									? Effect.succeed(
											CallObj.make({ fn: either.success, args: argsEval }),
										)
									: applyFunction(obj)(argsEval);
							}),
						),
					),
				),
			),
		StrExp: ({ value }) => Effect.succeed(StringObj.make({ value })),
		DiffExp: (diffExp) => evalDiff(diffExp)(env),
		ArrayExp: (arrayExp) => evalArrayExp(arrayExp)(env),
		IndexExp: (indexExp) => evalIndexExp(indexExp)(env),
	});

const evalIndexExp = (indexExp: IndexExp) => (env: Environment) =>
	Effect.all([Eval(indexExp.left)(env), Eval(indexExp.index)(env)]).pipe(
		Effect.flatMap(([left, index]) =>
			Effect.all([
				Schema.decodeUnknownEffect(ArrayObj)(left),
				Schema.decodeUnknownEffect(IntegerObj)(index),
			]).pipe(
				Effect.flatMap(([{ elements }, { value }]) =>
					Schema.decodeEffect(
						Schema.Int.pipe(
							Schema.check(
								Schema.isBetween({ minimum: 0, maximum: elements.length - 1 }),
							),
						),
					)(value).pipe(
						Effect.flatMap((idx) => {
							const element = elements[idx];
							return element === undefined
								? Effect.fail(
										new KennethEvalError({
											message: `index out of bounds: ${idx}`,
										}),
									)
								: Effect.succeed(element);
						}),
					),
				),
			),
		),
	);

const evalArrayExp = (arrayExp: ArrayExp) => (env: Environment) =>
	Effect.gen(function* () {
		const elements = yield* evalExpressions(arrayExp.elements, env);

		if (elements.length === 1 && isErrorObj(elements[0])) {
			return elements[0];
		}
		return ArrayObj.make({ elements });
	});

export const Eval =
	(node: KNode) =>
	(
		env: Environment,
	): Effect.Effect<
		Obj,
		KennethEvalError | Schema.SchemaError | KennethParseError,
		never
	> =>
		nodeEvalMatch(env)(node).pipe(Effect.withSpan("eval.Eval"));

export const evalDiff = (diffExp: DiffExp) =>
	Effect.fn("eval.Diff")(function* (env: Environment) {
		// yield* logDebug('evalDiff')
		// this is during running this function. the diff function to be sure! so it will return a number
		// NEED to do a soft eval of all the expressions here.
		const newEnv = Environment.make({
			store: env.store,
			outer: env.outer,
			idents: [...env.idents, ...diffExp.params],
		});
		const softEval = yield* Eval(diffExp.exp)(newEnv).pipe(
			Effect.flatMap(Schema.decodeUnknownEffect(PolynomialObj)),
		);

		const diffParam = diffExp.params[0];
		if (!diffParam) {
			return yield* new KennethEvalError({
				message: "diff requires at least one parameter",
			});
		}
		const diffSoftEval = yield* diffPolynomial(softEval, diffParam);

		// maybe simplest will be to convert back to exp and Eval.
		const convertToExp = (
			obj: PolynomialObj,
		): Effect.Effect<Exp, Schema.SchemaError> =>
			Match.value(obj).pipe(
				Match.tag("IntegerObj", ({ value }) =>
					Effect.succeed(nativeToIntExp(value)),
				),
				Match.tag("IdentObj", ({ identExp }) => Effect.succeed(identExp)),
				Match.tag("InfixObj", ({ left, operator, right }) =>
					Effect.all([
						Schema.decodeUnknownEffect(PolynomialObj)(left).pipe(
							Effect.flatMap(convertToExp),
						),
						Schema.decodeUnknownEffect(PolynomialObj)(right).pipe(
							Effect.flatMap(convertToExp),
						),
					]).pipe(
						Effect.map(([leftVal, rightVal]) =>
							OpInfixExp(operator)(leftVal)(rightVal),
						),
					),
				),
				Match.tag("CallObj", ({ fn, args }) =>
					Effect.forEach(args, (arg) =>
						Schema.decodeUnknownEffect(PolynomialObj)(arg).pipe(
							Effect.flatMap(convertToExp),
						),
					).pipe(
						Effect.map((convertedArgs) =>
							CallExp.make({
								token: { _tag: "(", literal: "(" },
								fn: Match.value(fn).pipe(
									Match.tag("BuiltInObj", ({ fn }) =>
										IdentExp.make({
											token: { _tag: "IDENT", literal: fn },
											value: fn,
										}),
									),
									Match.tag("FunctionObj", ({ params, body }) =>
										FuncExp.make({
											token: fnTokenSchema.make({
												literal: "fn",
											}),
											parameters: params,
											body,
										}),
									),
									Match.exhaustive,
								),
								args: convertedArgs,
							}),
						),
					),
				),
				Match.exhaustive,
			);

		const expResult = yield* convertToExp(diffSoftEval);

		yield* Effect.log("after convert", nodeString(expResult));

		// yield* logDebug('exp', expResult)
		// yield* logDebug('--------------------------')

		return yield* Eval(expResult)(env);
	});

export const applyFunction = (fn: FunctionObj | BuiltInObj) => (args: Obj[]) =>
	Match.value(fn).pipe(
		Match.tag("BuiltInObj", (fn) => builtInFnMap[fn.fn](...args)),
		Match.tag("FunctionObj", (fn) =>
			extendFunctionEnv(fn, args).pipe(
				Effect.flatMap((env) => Eval(fn.body)(env)),
				Effect.map(unwrapReturnvalue),
			),
		),
		Match.exhaustive,
		Effect.withSpan("eval.applyFunction"),
	);

export const extendFunctionEnv = (fn: FunctionObj, args: Obj[]) =>
	Effect.sync(() => {
		const env = createEnvironment(fn.env);
		for (let i = 0; i < fn.params.length; i++) {
			const param = fn.params[i];
			const arg = args[i];
			if (param && arg !== undefined) {
				set(env)(param.value, arg);
			}
		}
		return env;
	}).pipe(Effect.withSpan("eval.extendFunctionEnv"));

export const unwrapReturnvalue = (obj: Obj) =>
	isReturnObj(obj) ? obj.value : obj;

export const evalExpressions = (exps: readonly Exp[], env: Environment) =>
	Effect.forEach(exps, (exp) => Eval(exp)(env)).pipe(
		Effect.withSpan("eval.evalExpressions"),
	);

export const evalIdentExpression = (ident: IdentExp, env: Environment) =>
	get(env)(ident.value).pipe(Effect.withSpan("eval.evalIdentExpression"));

export const evalIfExpression = Effect.fn("eval.evalIfExpression")(function* (
	ie: IfExp,
	env: Environment,
) {
	const condition = yield* Eval(ie.condition)(env).pipe(Effect.map(isTruthy));
	return condition
		? yield* Eval(ie.consequence)(env)
		: ie.alternative
			? yield* Eval(ie.alternative)(env)
			: NULL;
});

export const isTruthy = Match.fn((obj: Obj) => obj).pipe(
	Match.tag("NullObj", () => false),
	Match.tag("BooleanObj", (obj) => obj.value),
	Match.orElse(() => true),
);

const evalStatements = (stmts: readonly Stmt[], env: Environment) =>
	Effect.gen(function* () {
		let result: Obj = NULL;
		for (const stmt of stmts) {
			result = yield* Eval(stmt)(env);
			if (isReturnObj(result)) {
				return result;
			}
		}
		return result;
	});

export const evalProgram = (stmts: readonly Stmt[], env: Environment) =>
	evalStatements(stmts, env).pipe(Effect.withSpan("eval.evalProgram"));

export const evalBlockStatement = (block: BlockStmt, env: Environment) =>
	evalStatements(block.statements, env).pipe(
		Effect.withSpan("eval.evalBlockStatement"),
	);

export const evalInfixExpression =
	(operator: InfixOperator) => (left: Obj) => (right: Obj) =>
		Effect.gen(function* () {
			if (
				isIdentObj(left) ||
				isIdentObj(right) ||
				isInfixObj(left) ||
				isInfixObj(right)
			) {
				return InfixObj.make({ left, operator, right }); // soft eval condition
			}
			if (isIntegerObj(left) && isIntegerObj(right)) {
				return evalIntegerInfixExpression(operator, left, right);
			}
			if (isStringObj(left) && isStringObj(right)) {
				const plus = yield* Schema.decodeUnknownEffect(
					Schema.Literal(TokenType.PLUS),
				)(operator);
				return evalStringInfixExpression(plus, left, right);
			}
			if (operator === TokenType.EQ) {
				return nativeBoolToObjectBool(left === right); // we do object equality I guess?
			}
			if (operator === TokenType.NOT_EQ) {
				return nativeBoolToObjectBool(left !== right);
			}
			return yield* new KennethEvalError({
				message:
					left._tag !== right._tag
						? `type mismatch: ${left._tag} ${operator} ${right._tag}`
						: `unknown operator: ${left._tag} ${operator} ${right._tag}`,
			});
		}).pipe(Effect.withSpan("eval.evalInfixExpression"));

const nativeToObj = Match.fn(
	(result: number | boolean | string) => result,
).pipe(
	Match.when(Match.boolean, (bool) => nativeBoolToObjectBool(bool)),
	Match.when(Match.number, (num) => IntegerObj.make({ value: num })),
	Match.when(Match.string, (str) => StringObj.make({ value: str })),
	Match.exhaustive,
);

export const evalIntegerInfixExpression = (
	operator: InfixOperator,
	left: IntegerObj,
	right: IntegerObj,
) => nativeToObj(OPERATOR_TO_FUNCTION_MAP[operator](left.value, right.value));

export const evalStringInfixExpression = (
	operator: typeof TokenType.PLUS,
	left: StringObj,
	right: StringObj,
) =>
	nativeToObj(
		STRING_OPERATOR_TO_FUNCTION_MAP[operator](left.value, right.value),
	);

export const evalPrefixExpression =
	(operator: PrefixOperator) => (right: Obj) =>
		Match.value(operator).pipe(
			Match.when(TokenType.BANG, () => evalBangOperatorExpression(right)),
			Match.when(TokenType.MINUS, () =>
				Schema.decodeUnknownEffect(IntegerObj)(right).pipe(
					Effect.flatMap(evalMinusPrefixOperatorExpression),
				),
			),
			Match.exhaustive,
		);

export const evalMinusPrefixOperatorExpression = (right: IntegerObj) =>
	Effect.succeed(IntegerObj.make({ value: -right.value }));

export const evalBangOperatorExpression = (right: Obj) =>
	Effect.succeed(
		Match.value(right).pipe(
			Match.tag("BooleanObj", (obj) => (obj.value ? FALSE : TRUE)),
			Match.tag("NullObj", () => TRUE),
			Match.orElse(() => FALSE),
		),
	).pipe(Effect.withSpan("eval.evalBangOperatorExpression"));

export type ProgramInterpretation = {
	program: Program;
	evaluation: Obj;
	lexerStory: {
		input: string;
		tokens: Token[];
		pos1History: number[][];
		pos2History: number[][];
	};
};

export class Evaluator extends Context.Service<Evaluator>()(
	"monkey/Evaluator",
	{
		make: Effect.gen(function* () {
			const parser = yield* Parser;
			const run = Effect.fn("eval.run")(function* (input: string) {
				yield* parser.init(input);
				const program = yield* parser.parseProgramOptimized;
				const env = createEnvironment();
				return yield* nodeEvalMatch(env)(program);
			});

			const runAndInterpret = (
				input: string,
				env: Environment = createEnvironment(),
			): Effect.Effect<
				ProgramInterpretation,
				Schema.SchemaError | KennethEvalError | KennethParseError,
				never
			> =>
				Effect.gen(function* () {
					yield* parser.init(input);
					const program = yield* parser.parseProgram;
					const lexerStory = yield* parser.getLexerStory;
					const parserStory = yield* parser.getParserStory;
					const evaluation = yield* nodeEvalMatch(env)(program);
					return {
						program,
						evaluation,
						lexerStory,
						parserStory,
					};
				});

			return {
				run,
				runAndInterpret,
			};
		}),
	},
) {
	static readonly Default = Layer.effect(Evaluator)(Evaluator.make).pipe(
		Layer.provide(Parser.Default),
	);
}
