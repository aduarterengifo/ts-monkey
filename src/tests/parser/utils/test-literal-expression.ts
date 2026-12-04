import { Effect, Match } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import { BoolExpEq } from "@/schemas/nodes/exps/boolean";
import { IdentExpEq, nativeToIdentExp } from "@/schemas/nodes/exps/ident";
import { IntExpEq } from "@/schemas/nodes/exps/int";
import { StrExpEq } from "@/schemas/nodes/exps/str";
import { type Exp, nativeToExp } from "@/schemas/nodes/exps/union";

export const testLiteralExpression = (
	exp: Exp,
	value: string | number | boolean,
) =>
	Effect.gen(function* () {
		return !Match.value(exp).pipe(
			Match.tag(
				"StrExp",
				(strExp) =>
					typeof value === "string" && StrExpEq(strExp, nativeToExp(value)),
			),
			Match.tag(
				"IntExp",
				(intExp) =>
					typeof value === "number" && IntExpEq(intExp, nativeToExp(value)),
			),
			Match.tag(
				"BoolExp",
				(boolExp) =>
					typeof value === "boolean" && BoolExpEq(boolExp, nativeToExp(value)),
			),
			// A string value tests an identifier (Monkey's testLiteralExpression
			// treats strings as identifier names, not string literals).
			Match.tag(
				"IdentExp",
				(identExp) =>
					typeof value === "string" &&
					IdentExpEq(identExp, nativeToIdentExp(value)),
			),
			Match.orElse(() => false),
		)
			? yield* new KennethParseError({
					message: `${exp._tag} not equal to ${value}`,
				})
			: undefined;
	});
