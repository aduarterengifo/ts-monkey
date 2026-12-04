import { Console, Effect, Schema } from "effect";
import { nativeToExp } from "@/schemas/nodes/exps/union";
import { ReturnStmt } from "@/schemas/nodes/stmts/return";
import { isExpStmt, Stmt } from "@/schemas/nodes/stmts/union";
import { nodeString } from "@/schemas/nodes/union";

const program = Effect.gen(function* () {
	const istmt = nativeToExp(6);
	const rstmt = ReturnStmt.make({
		token: { _tag: "let", literal: "let" },
		value: istmt,
	}) as Stmt;
	yield* Console.log(yield* Schema.decodeEffect(Stmt)(rstmt));

	if (isExpStmt(rstmt)) {
		yield* Effect.log(`${nodeString(rstmt)}`);
	}
}).pipe(
	Effect.withSpan("program", {
		attributes: { source: "Playground" },
	}),
);

Effect.runSync(program);
