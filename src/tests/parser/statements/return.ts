import { Effect } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import type { Stmt } from "@/schemas/nodes/stmts/union";
import { tokenLiteral } from "@/schemas/nodes/union";
import { isReturnStatement } from "@/services/ast";

// Plain control flow rather than Match.value over the recursive Stmt union,
// which makes TS's mapped-type machinery blow up ("excessively deep").
export const testReturnStatement = (statement: Stmt, _name: string) =>
	Effect.gen(function* () {
		if (tokenLiteral(statement) !== "return") {
			return yield* new KennethParseError({
				message: `expected tokenLiteral(statement) to be return instead got ${tokenLiteral(statement)}`,
			});
		}
		if (!isReturnStatement(statement)) {
			return yield* new KennethParseError({
				message: "expected statement to be return statement",
			});
		}
		return true;
	});
