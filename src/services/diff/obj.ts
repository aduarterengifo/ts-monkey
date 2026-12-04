import { Effect, Match, Schema } from "effect";
import { BuiltInDiffFunc } from "@/schemas/built-in/diff";
import { CallExp } from "@/schemas/nodes/exps/call";
import { OpInfixExp } from "@/schemas/nodes/exps/infix";
import { nativeToIntExp } from "@/schemas/nodes/exps/int";
import { opPrefixExp } from "@/schemas/nodes/exps/prefix";
import { BuiltInObj } from "@/schemas/objs/built-in";
import { BuiltInCallObj, CallObj } from "@/schemas/objs/call";
import { IdentObj } from "@/schemas/objs/ident";
import { InfixObj } from "@/schemas/objs/infix";
import { IntegerObj, ONE } from "@/schemas/objs/int";
import {
	chainRule,
	constantRule,
	PolynomialObj,
	powerRule,
	productRule,
	quotientRule,
	sumAndDifferenceRule,
} from "@/schemas/objs/unions/polynomials";
import { KennethParseError } from "../../errors/kenneth/parse";
import {
	expectIdentEquivalence,
	IdentExp,
} from "../../schemas/nodes/exps/ident";
import { TokenType } from "../../schemas/token-types/union";
import { objInspect } from "../object";
import { makeLambda } from "./helper";

const baseBuiltInDiffFunc = (x: IdentExp) =>
	Effect.fnUntraced(function* ({ fn, args }: CallObj) {
		return yield* Schema.decodeUnknownEffect(BuiltInObj)(fn).pipe(
			Effect.flatMap((fn) =>
				Schema.decodeUnknownEffect(BuiltInDiffFunc)(fn.fn).pipe(
					Effect.flatMap((diffFn) =>
						Match.value(diffFn).pipe(
							Match.when(
								"sin",
								Effect.fnUntraced(function* () {
									return yield* Schema.decodeUnknownEffect(PolynomialObj)(
										args[0],
									).pipe(
										Effect.flatMap((g) =>
											Match.value(g).pipe(
												Match.tag("IdentObj", () =>
													Effect.succeed(
														CallObj.make({
															fn: BuiltInObj.make({ fn: "cos" }),
															args,
														}),
													),
												),
												Match.tag("IntegerObj", () =>
													Effect.succeed(
														CallObj.make({
															fn: BuiltInObj.make({ fn: "cos" }),
															args,
														}),
													),
												),
												Match.orElse(() =>
													Effect.gen(function* () {
														yield* Effect.log(
															`Differentiating sin with arg type: ${g._tag}`,
														);
														const chain = yield* chainRule(
															CallObj.make({
																fn: BuiltInObj.make({ fn: "sin" }),
																args: [IdentObj.make({ identExp: x })],
															}),
															g,
															x,
														);

														yield* Effect.log("chain", objInspect(chain));

														return chain;
													}).pipe(
														Effect.tap((x) =>
															Effect.annotateCurrentSpan(
																"chain",
																objInspect(x),
															),
														),
													),
												),
											),
										),
									);
								}),
							),
							Match.when(
								"cos",
								Effect.fnUntraced(function* () {
									return yield* makeLambda(
										x,
										args,
										opPrefixExp("-")(
											CallExp.make({
												token: {
													_tag: "(",
													literal: "(",
												},
												fn: IdentExp.make({
													token: {
														_tag: "IDENT",
														literal: "sin",
													},
													value: "sin",
												}),
												args: [x],
											}),
										),
									);
								}),
							),
							Match.when(
								"tan",
								Effect.fnUntraced(function* () {
									return yield* makeLambda(
										x,
										args,
										OpInfixExp("/")(nativeToIntExp(1))(
											OpInfixExp("**")(
												CallExp.make({
													token: {
														_tag: "(",
														literal: "(",
													},
													fn: IdentExp.make({
														token: {
															_tag: "IDENT",
															literal: "cos",
														},
														value: "cos",
													}),
													args: [x],
												}),
											)(nativeToIntExp(2)),
										),
									);
								}),
							),
							Match.when(
								"ln",
								Effect.fnUntraced(function* () {
									return yield* makeLambda(
										x,
										args,
										OpInfixExp("/")(nativeToIntExp(1))(x),
									);
								}),
							),
							Match.when("exp", () =>
								Effect.succeed(BuiltInCallObj("exp")(args)),
							),
							Match.exhaustive,
						),
					),
				),
			),
			Effect.tap((_x) => Effect.log("hit")),
		);
	});

const processTerm = Effect.fnUntraced(function* (
	exp: PolynomialObj,
	x: IdentExp,
) {
	return yield* Match.value(exp).pipe(
		Match.tag("IntegerObj", () => constantRule),
		Match.tag("IdentObj", () => powerRule(ONE, ONE, x)),
		Match.tag("InfixObj", ({ left, operator, right }) =>
			Schema.decodeUnknownEffect(
				Schema.Literals([TokenType.ASTERISK, TokenType.EXPONENT]),
			)(operator).pipe(
				Effect.flatMap((operator) =>
					Match.value(operator).pipe(
						Match.when(TokenType.ASTERISK, () =>
							Schema.decodeUnknownEffect(IntegerObj)(left).pipe(
								Effect.flatMap((coeff) =>
									Match.value(right).pipe(
										Match.tag("IdentObj", () => Effect.succeed(coeff)),
										Match.tag(
											"InfixObj",
											({ operator: secondOperator, right: secondRight }) =>
												Effect.all([
													Schema.decodeUnknownEffect(
														Schema.Literal(TokenType.EXPONENT),
													)(secondOperator),
													Schema.decodeUnknownEffect(IntegerObj)(secondRight),
												]).pipe(
													Effect.flatMap(([_operator, power]) =>
														powerRule(coeff, power, x),
													),
												),
										),
										Match.orElse(() =>
											Effect.fail(new KennethParseError({ message: "failed" })),
										),
									),
								),
							),
						),
						Match.when(TokenType.EXPONENT, () =>
							Schema.decodeUnknownEffect(IdentObj)(left).pipe(
								Effect.flatMap(({ identExp }) =>
									Effect.gen(function* () {
										yield* expectIdentEquivalence(identExp, x);

										const integerObj =
											yield* Schema.decodeUnknownEffect(IntegerObj)(right);

										return yield* powerRule(ONE, integerObj, x);
									}),
								),
							),
						),
						Match.exhaustive,
					),
				),
			),
		),
		Match.tag("CallObj", baseBuiltInDiffFunc(x)),
		Match.exhaustive,
	);
});

// powerRule(ONE, ONE, x)

export const diffPolynomialStep: (
	obj: PolynomialObj,
	x: IdentExp,
) => Effect.Effect<
	PolynomialObj,
	Schema.SchemaError | KennethParseError,
	never
> = Effect.fnUntraced(function* (obj: PolynomialObj, x: IdentExp) {
	return yield* Match.value(obj).pipe(
		Match.tag("IntegerObj", () => constantRule), // leaf
		Match.tag("CallObj", baseBuiltInDiffFunc(x)),
		Match.tag("IdentObj", () => powerRule(ONE, ONE, x)), // leaf
		Match.tag("InfixObj", ({ left, operator, right }) =>
			Effect.all([
				Schema.decodeUnknownEffect(PolynomialObj)(left),
				Schema.decodeUnknownEffect(
					Schema.Literals([
						TokenType.MINUS,
						TokenType.PLUS,
						TokenType.ASTERISK,
						TokenType.SLASH,
						TokenType.EXPONENT,
					]),
				)(operator),
				Schema.decodeUnknownEffect(PolynomialObj)(right),
			]).pipe(
				Effect.flatMap(([left, operator, right]) =>
					Match.value(operator).pipe(
						Match.when(TokenType.ASTERISK, () => productRule(left, right, x)),
						Match.when(TokenType.SLASH, () => quotientRule(left, right, x)),
						Match.when(TokenType.EXPONENT, (operator) =>
							Match.value(left).pipe(
								Match.tag("InfixObj", () =>
									chainRule(
										InfixObj.make({
											left: IdentObj.make({ identExp: x }),
											operator,
											right,
										}),
										left,
										x,
									),
								),
								Match.orElse(() => processTerm(obj, x)),
							),
						),
						Match.when(TokenType.PLUS, (plus) =>
							sumAndDifferenceRule(left, right, x, plus),
						),
						Match.when(TokenType.MINUS, (minus) =>
							sumAndDifferenceRule(left, right, x, minus),
						),
						Match.exhaustive,
					),
				),
			),
		),
		Match.exhaustive,
		Effect.tap((_x) => Effect.log("outer obj", objInspect(obj))),
	);
});

export const diffPolynomial = Effect.fn("diff.outer")(function* (
	obj: PolynomialObj,
	x: IdentExp,
) {
	return yield* diffPolynomialStep(obj, x);
});
