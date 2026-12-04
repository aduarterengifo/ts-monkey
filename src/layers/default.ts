import { Layer } from "effect";
import { Evaluator } from "../services/evaluator";
import { Lexer } from "../services/lexer";
import { LexerStateService } from "../services/lexer/state";
import { Parser } from "../services/parser";

// Each `.Default` already wires its own deps; merging exposes the lower-level
// services (lexer, parser) so programs and tests that consume them directly can
// run on the shared layer alongside the full Evaluator.
export const defaultLayer = Layer.mergeAll(
	Evaluator.Default,
	Parser.Default,
	Lexer.Default,
	LexerStateService.Default,
);
