import { type Effect, ManagedRuntime } from "effect";
import { defaultLayer } from "../layers/default";
import type { Evaluator } from "../services/evaluator";
import type { Lexer } from "../services/lexer";
import type { LexerStateService } from "../services/lexer/state";
import type { Parser } from "../services/parser";

export const runtimeDefault = ManagedRuntime.make(defaultLayer);

type DefaultEnv = Evaluator | Parser | Lexer | LexerStateService;

export const runPromiseInDefault = <T, E>(
	eff: Effect.Effect<T, E, DefaultEnv>,
) => runtimeDefault.runPromise(eff);
