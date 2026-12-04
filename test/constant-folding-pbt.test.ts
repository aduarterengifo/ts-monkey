import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Tracer } from "effect";
import * as fc from "fast-check";
import { IdentExp } from "@/schemas/nodes/exps/ident";
import { Program } from "@/schemas/nodes/program";
import { IdentObj } from "@/schemas/objs/ident";
import { OpInfixObj } from "@/schemas/objs/infix";
import { IntegerObj } from "@/schemas/objs/int";
import type { PolynomialObj } from "@/schemas/objs/unions/polynomials";
import { TokenType } from "@/schemas/token-types/union";
import { diffPolynomial } from "@/services/diff/obj";
import { Eval } from "@/services/evaluator";
import { objInspect } from "@/services/object";
import { createEnvironment } from "@/services/object/environment";
import { Parser } from "@/services/parser";
import { constantFoldingOverStmt } from "@/services/parser/constant-folding";

// Pure constant arithmetic/comparison/string/let/return expressions for PBT.
// Excludes division to avoid division-by-zero traps and keeps integer magnitudes small.
const intLit = fc.integer({ min: 0, max: 15 }).map(String);
const arithOp = fc.constantFrom("+", "-", "*");
const cmpOp = fc.constantFrom("<", ">", "==", "!=");

const arithExprArb: fc.Arbitrary<string> = fc
	.tuple(
		intLit,
		fc.array(fc.tuple(arithOp, intLit), { minLength: 1, maxLength: 6 }),
	)
	.map(
		([head, tail]) => head + tail.map(([op, rhs]) => ` ${op} ${rhs}`).join(""),
	);

const cmpExprArb: fc.Arbitrary<string> = fc
	.tuple(arithExprArb, cmpOp, arithExprArb)
	.map(([lhs, op, rhs]) => `(${lhs}) ${op} (${rhs})`);

const strPart = fc.constantFrom("a", "foo", "bar", "xyz", "123");
const strConcatArb: fc.Arbitrary<string> = fc
	.array(strPart, { minLength: 1, maxLength: 5 })
	.map((parts) => parts.map((s) => `"${s}"`).join(" + "));

const programArb: fc.Arbitrary<string> = fc.oneof(
	arithExprArb,
	cmpExprArb,
	strConcatArb,
	fc
		.tuple(arithExprArb, arithExprArb)
		.map(([a, b]) => `let x = ${a}; let y = ${b}; x + y;`),
	fc
		.tuple(arithExprArb, arithExprArb)
		.map(([a, b]) => `let x = ${a}; return x * (${b});`),
);

describe("property: constantFoldingOverStmt soundness", () => {
	it("Eval(constantFoldingOverStmt(ast)) === Eval(ast) for arbitrary programs", () =>
		fc.assert(
			fc.asyncProperty(programArb, (src) =>
				Effect.runPromise(
					Effect.gen(function* () {
						const parser = yield* Parser;
						yield* parser.init(src);
						const ast = yield* parser.parseProgram;

						const foldedStatements = yield* Effect.forEach(
							ast.statements,
							constantFoldingOverStmt,
						);
						const foldedAst = Program.make({
							token: ast.token,
							statements: foldedStatements,
						});

						const originalVal = yield* Eval(ast)(createEnvironment());
						const foldedVal = yield* Eval(foldedAst)(createEnvironment());

						expect(foldedVal).toEqual(originalVal);
						expect(objInspect(foldedVal)).toBe(objInspect(originalVal));
					}).pipe(Effect.provide(Parser.Default)),
				),
			),
			{ numRuns: 120 },
		));

	it("folds pure constant arithmetic trees down to a single literal node", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const parser = yield* Parser;
				yield* parser.init("(2 + 3) * (4 + 5) - 10;");
				const ast = yield* parser.parseProgram;
				const folded = yield* Effect.forEach(
					ast.statements,
					constantFoldingOverStmt,
				);
				expect(folded).toHaveLength(1);
				const stmt = folded[0];
				expect(stmt?._tag).toBe("ExpStmt");
				if (stmt?._tag === "ExpStmt") {
					expect(stmt.expression._tag).toBe("IntExp");
					if (stmt.expression._tag === "IntExp") {
						expect(stmt.expression.value).toBe(35);
					}
				}
			}).pipe(Effect.provide(Parser.Default)),
		));
});

describe("counting-Tracer proof: O(1) top-level spans (no per-token / per-node tracing)", () => {
	const makeCountingTracer = () => {
		const spans: Array<string> = [];
		const tracer = Tracer.make({
			span(options) {
				spans.push(options.name);
				return new Tracer.NativeSpan(options);
			},
		});
		return { spans, layer: Layer.succeed(Tracer.Tracer, tracer) };
	};

	it("Parser.parseProgram and parseProgramOptimized emit 1 span regardless of token count", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const manyStatements = Array.from(
					{ length: 40 },
					(_, i) => `let x = (${i} + 1) * (${i} + 2) - ${i};`,
				).join("\n");

				const unopt = makeCountingTracer();
				yield* Effect.gen(function* () {
					const parser = yield* Parser;
					yield* parser.init(manyStatements);
					const prog = yield* parser.parseProgram;
					expect(prog.statements).toHaveLength(40);
				}).pipe(Effect.provide(Layer.merge(Parser.Default, unopt.layer)));
				expect(unopt.spans).toEqual(["parser.parseProgram"]);

				const opt = makeCountingTracer();
				yield* Effect.gen(function* () {
					const parser = yield* Parser;
					yield* parser.init(manyStatements);
					const prog = yield* parser.parseProgramOptimized;
					expect(prog.statements).toHaveLength(40);
				}).pipe(Effect.provide(Layer.merge(Parser.Default, opt.layer)));
				expect(opt.spans).toEqual(["parser.parseProgramOptimized"]);
			}),
		));

	it("diffPolynomial emits 1 span regardless of polynomial AST size", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const x = IdentExp.make({
					token: { _tag: TokenType.IDENT, literal: "x" },
					value: "x",
				});
				const xObj = IdentObj.make({ identExp: x });

				// Build a 16-term sum: (1 * x^2) + (2 * x^3) + ... + (16 * x^17)
				let poly: PolynomialObj = IntegerObj.make({ value: 1 });
				for (let i = 1; i <= 16; i++) {
					const term = OpInfixObj(TokenType.ASTERISK)(
						IntegerObj.make({ value: i }),
						OpInfixObj(TokenType.EXPONENT)(
							xObj,
							IntegerObj.make({ value: i + 1 }),
						),
					);
					poly = OpInfixObj(TokenType.PLUS)(poly, term);
				}

				const { spans, layer } = makeCountingTracer();
				const derivative = yield* diffPolynomial(poly, x).pipe(
					Effect.provide(layer),
				);
				expect(derivative._tag).toBe("InfixObj");
				expect(spans).toEqual(["diff.outer"]);
			}),
		));
});
