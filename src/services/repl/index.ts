import { Context, Effect } from "effect";
import { LexerStateService } from "../lexer/state";

export class REPL extends Context.Service<REPL>()("monkey/REPL", {
	make: Effect.gen(function* () {
		yield* LexerStateService;
		return {};
	}),
}) {}
