import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import * as fc from "fast-check";
import { defaultLayer } from "@/layers/default";
import { nodeString } from "@/schemas/nodes/union";
import { BooleanObj } from "@/schemas/objs/bool";
import { IntegerObj } from "@/schemas/objs/int";
import { Evaluator } from "@/services/evaluator";
import { getExpFromProgram } from "../parse/helper";

// The oracle is the host JavaScript engine: `new Function` evaluates the very
// same source text under standard C-family precedence and associativity, which
// Monkey shares for +,-,* and the comparison operators. It is a genuinely
// independent evaluator — no part of the interpreter under test is reused.
const jsNumber = (src: string): number =>
	(new Function(`return (${src});`) as () => number)();

const term = fc.integer({ min: 0, max: 12 });
const arithOp = fc.constantFrom("+", "-", "*");
// Flat (unparenthesized) chains exercise operator precedence differentially:
// Monkey's Pratt parser and JS must agree on how `a - b * c + d` groups.
const arithExpr: fc.Arbitrary<string> = fc
	.tuple(
		term,
		fc.array(fc.tuple(arithOp, term), { minLength: 1, maxLength: 6 }),
	)
	.map(
		([first, rest]) =>
			String(first) + rest.map(([o, t]) => ` ${o} ${t}`).join(""),
	);

const evalInt = (input: string) =>
	Effect.gen(function* () {
		const evaluator = yield* Evaluator;
		const obj = yield* evaluator.run(input);
		const int = yield* Schema.decodeUnknownEffect(IntegerObj)(obj);
		return int.value;
	});

const evalBool = (input: string) =>
	Effect.gen(function* () {
		const evaluator = yield* Evaluator;
		const obj = yield* evaluator.run(input);
		const bool = yield* Schema.decodeUnknownEffect(BooleanObj)(obj);
		return bool.value;
	});

describe("differential: integer arithmetic vs JS", () => {
	it("matches host evaluation and precedence", () =>
		fc.assert(
			fc.asyncProperty(fc.tuple(arithExpr), ([src]) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const got = yield* evalInt(src);
							expect(got).toBe(jsNumber(src));
						}).pipe(Effect.provide(defaultLayer)),
					).pipe(Effect.asVoid),
				),
			),
		));

	// Reprinting through the fully-parenthesized AST must preserve the value:
	// a precedence/round-trip invariant checked against the evaluator itself.
	it("reprinted AST evaluates identically", () =>
		fc.assert(
			fc.asyncProperty(fc.tuple(arithExpr), ([src]) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const exp = yield* getExpFromProgram(src);
							const reprinted = nodeString(exp);
							const original = yield* evalInt(src);
							const roundTripped = yield* evalInt(reprinted);
							expect(roundTripped).toBe(original);
						}).pipe(Effect.provide(defaultLayer)),
					).pipe(Effect.asVoid),
				),
			),
		));
});

describe("differential: integer comparisons vs JS", () => {
	const cmp = fc.constantFrom("<", ">", "==", "!=");
	const int = fc.integer({ min: -50, max: 50 });

	it("matches host comparison", () =>
		fc.assert(
			fc.asyncProperty(fc.tuple(int, int, cmp), ([a, b, op]) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const got = yield* evalBool(`${a} ${op} ${b}`);
							const want =
								op === "<"
									? a < b
									: op === ">"
										? a > b
										: op === "=="
											? a === b
											: a !== b;
							expect(got).toBe(want);
						}).pipe(Effect.provide(defaultLayer)),
					).pipe(Effect.asVoid),
				),
			),
		));
});
