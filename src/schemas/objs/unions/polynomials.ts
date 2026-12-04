import { Effect, Schema } from "effect";
import type { IdentExp } from "@/schemas/nodes/exps/ident";
import { TokenType } from "@/schemas/token-types/union";
import { diffPolynomialStep } from "@/services/diff/obj";
import { CallObj, type CallObjEncoded } from "../call";
import { IdentObj } from "../ident";
import { InfixObj, type InfixObjEncoded, OpInfixObj } from "../infix";
import { IntegerObj } from "../int";

export type PolynomialObj = IntegerObj | IdentObj | InfixObj | CallObj;
export type PolynomialObjEncoded =
	| IntegerObj
	| IdentObj
	| InfixObjEncoded
	| CallObjEncoded;

export const PolynomialObj = Schema.suspend(
	(): Schema.Codec<PolynomialObj, PolynomialObjEncoded> =>
		Schema.Union([IntegerObj, IdentObj, InfixObj, CallObj]),
);

export const newTerm = (coeff: number, x: IdentObj, power: number) =>
	InfixObj.make({
		left: IntegerObj.make({ value: coeff }),
		operator: TokenType.ASTERISK,
		right: InfixObj.make({
			left: x,
			operator: TokenType.EXPONENT,
			right: IntegerObj.make({ value: power }),
		}),
	});

const diffBoth = (f: PolynomialObj, g: PolynomialObj, x: IdentExp) =>
	Effect.all([diffPolynomialStep(f, x), diffPolynomialStep(g, x)]);

export const quotientRule = (f: PolynomialObj, g: PolynomialObj, x: IdentExp) =>
	diffBoth(f, g, x).pipe(
		Effect.map(([df, dg]) =>
			InfixObj.make({
				left: InfixObj.make({
					left: OpInfixObj(TokenType.ASTERISK)(df, g),
					operator: TokenType.MINUS,
					right: OpInfixObj(TokenType.ASTERISK)(f, dg),
				}),
				operator: TokenType.SLASH,
				right: InfixObj.make({
					left: g,
					operator: TokenType.EXPONENT,
					right: IntegerObj.make({ value: 2 }),
				}),
			}),
		),
	);

export const productRule = Effect.fnUntraced(function* (
	f: PolynomialObj,
	g: PolynomialObj,
	x: IdentExp,
) {
	const [df, dg] = yield* diffBoth(f, g, x);
	return InfixObj.make({
		left: OpInfixObj(TokenType.ASTERISK)(df, g),
		operator: TokenType.PLUS,
		right: OpInfixObj(TokenType.ASTERISK)(f, dg),
	});
});

export const sumAndDifferenceRule = Effect.fnUntraced(function* (
	f: PolynomialObj,
	g: PolynomialObj,
	x: IdentExp,
	operator: typeof TokenType.PLUS | typeof TokenType.MINUS,
) {
	const [df, dg] = yield* diffBoth(f, g, x);
	return InfixObj.make({
		left: df,
		operator,
		right: dg,
	});
});

export const powerRule = (coeff: IntegerObj, power: IntegerObj, x: IdentExp) =>
	Effect.succeed(
		newTerm(
			coeff.value * power.value,
			IdentObj.make({ identExp: x }),
			power.value - 1,
		),
	);

export const constantRule = Effect.succeed(IntegerObj.make({ value: 0 }));

// Explicit return type + plain switch: breaks the implicit-any recursion cycle
// and avoids Match.value over the recursive union collapsing to `never`.
export const recursivelySubstitute = (
	f: PolynomialObj,
	g: PolynomialObj,
): Effect.Effect<PolynomialObj, Schema.SchemaError, never> =>
	Effect.gen(function* () {
		switch (f._tag) {
			case "IdentObj":
				return g;
			case "IntegerObj":
				return f;
			case "InfixObj": {
				const [dl, dr] = yield* Effect.all([
					Schema.decodeUnknownEffect(PolynomialObj)(f.left),
					Schema.decodeUnknownEffect(PolynomialObj)(f.right),
				]);
				const [left, right] = yield* Effect.all([
					recursivelySubstitute(dl, g),
					recursivelySubstitute(dr, g),
				]);
				return InfixObj.make({ left, operator: f.operator, right });
			}
			case "CallObj":
				return CallObj.make({ fn: f.fn, args: [g] });
		}
	});

export const chainRule = Effect.fnUntraced(function* (
	f: PolynomialObj,
	g: PolynomialObj,
	x: IdentExp,
) {
	const [left, right] = yield* Effect.all([
		diffPolynomialStep(f, x),
		diffPolynomialStep(g, x),
	]);
	const substituted = yield* recursivelySubstitute(left, g);
	return InfixObj.make({
		left: substituted,
		operator: TokenType.ASTERISK,
		right,
	});
});
