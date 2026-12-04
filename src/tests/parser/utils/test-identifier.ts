import { Effect } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import type { Exp } from "@/schemas/nodes/exps/union";
import { nodeString, tokenLiteral } from "@/schemas/nodes/union";
import { isIdentExpression } from "@/services/ast";

export const testIdentExp = (expression: Exp, value: string) =>
	Effect.suspend(() =>
		!isIdentExpression(expression)
			? new KennethParseError({
					message: `Expected expression to be IdentExpression got ${nodeString(expression)}`,
				})
			: expression.value !== value
				? new KennethParseError({
						message: `Expected identExpression.Value to be ${value}, got ${expression.value}`,
					})
				: tokenLiteral(expression) !== value
					? new KennethParseError({
							message: `Expected ident.TokenLiteral to be ${value}, got ${tokenLiteral(expression)}`,
						})
					: Effect.succeed(true),
	);
