import { Effect } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import type { LetStmt } from "@/schemas/nodes/stmts/let";
import type { Stmt } from "@/schemas/nodes/stmts/union";
import { tokenLiteral } from "@/schemas/nodes/union";
import { isLetStatement } from "@/services/ast";

// Plain control flow rather than Match.value over the recursive Stmt union,
// which makes TS's mapped-type machinery blow up ("excessively deep").
export const testLetStatement = (statement: Stmt, name: string) =>
	Effect.gen(function* () {
		if (tokenLiteral(statement) !== "let") {
			return yield* new KennethParseError({
				message: `expected statement.tokenLiteral() to be let instead got ${tokenLiteral(statement)}`,
			});
		}
		if (!isLetStatement(statement)) {
			return yield* new KennethParseError({
				message: "expected statement to be a let statement",
			});
		}
		const letStmt = statement as LetStmt;
		if (letStmt.name.value !== name) {
			return yield* new KennethParseError({
				message: `expected statement.name.value to be ${name} instead got ${letStmt.name.value}`,
			});
		}
		if (tokenLiteral(letStmt.name) !== name) {
			return yield* new KennethParseError({
				message: `expected letStmt.name.tokenLiteral() to be name instead got ${tokenLiteral(letStmt.name)}`,
			});
		}
		return true;
	});
