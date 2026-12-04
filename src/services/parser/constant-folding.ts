import { Effect, Match, Result, Schema } from "effect";
import { decodeUnknownResult } from "effect/Schema";
import { InfixExp } from "../../schemas/nodes/exps/infix";
import { IntExp } from "../../schemas/nodes/exps/int";
import { StrExp } from "../../schemas/nodes/exps/str";
import { type Exp, nativeToExp } from "../../schemas/nodes/exps/union";
import { BlockStmt } from "../../schemas/nodes/stmts/block";
import { ExpStmt } from "../../schemas/nodes/stmts/exp";
import { LetStmt } from "../../schemas/nodes/stmts/let";
import { ReturnStmt } from "../../schemas/nodes/stmts/return";
import type { Stmt } from "../../schemas/nodes/stmts/union";
import { TokenType } from "../../schemas/token-types/union";
import {
	OPERATOR_TO_FUNCTION_MAP,
	STRING_OPERATOR_TO_FUNCTION_MAP,
} from "../evaluator/constants";

export const constantFoldingOverStmt: (
	stmt: Stmt,
) => Effect.Effect<Stmt, never, never> = Match.fn((stmt: Stmt) => stmt).pipe(
	Match.tag("BlockStmt", ({ token, statements }) =>
		Effect.gen(function* () {
			return BlockStmt.make({
				token,
				statements: yield* Effect.forEach(statements, constantFoldingOverStmt),
			});
		}),
	),
	Match.tag("ExpStmt", ({ token, expression }) =>
		Effect.gen(function* () {
			return ExpStmt.make({
				token,
				expression: yield* constantFoldingOverExp(expression),
			});
		}),
	),
	Match.tag("ReturnStmt", ({ token, value }) =>
		Effect.gen(function* () {
			return ReturnStmt.make({
				token,
				value: yield* constantFoldingOverExp(value),
			});
		}),
	),
	Match.tag("LetStmt", ({ token, name, value }) =>
		Effect.gen(function* () {
			return LetStmt.make({
				token,
				name,
				value: yield* constantFoldingOverExp(value),
			});
		}),
	),
	Match.exhaustive,
);

const constantFoldingOverExp: (exp: Exp) => Effect.Effect<Exp, never, never> =
	Match.fn((exp: Exp) => exp).pipe(
		Match.tag("InfixExp", ({ token, left, operator, right }) =>
			Effect.gen(function* () {
				const foldedLeft = yield* constantFoldingOverExp(left);
				const foldedRight = yield* constantFoldingOverExp(right);

				const intResult = Schema.decodeUnknownResult(
					Schema.Struct({ left: IntExp, right: IntExp }),
				)({
					left: foldedLeft,
					right: foldedRight,
				});

				if (Result.isSuccess(intResult)) {
					return nativeToExp(
						OPERATOR_TO_FUNCTION_MAP[operator](
							intResult.success.left.value,
							intResult.success.right.value,
						),
					);
				}

				const strResult = decodeUnknownResult(
					Schema.Struct({
						left: StrExp,
						operator: Schema.Literal(TokenType.PLUS),
						right: StrExp,
					}),
				)({ left: foldedLeft, operator, right: foldedRight });

				if (Result.isSuccess(strResult)) {
					return nativeToExp(
						STRING_OPERATOR_TO_FUNCTION_MAP[strResult.success.operator](
							strResult.success.left.value,
							strResult.success.right.value,
						),
					);
				}
				return InfixExp.make({
					token,
					left: foldedLeft,
					operator,
					right: foldedRight,
				});
			}),
		),
		Match.orElse((other) => Effect.succeed(other)),
	);
