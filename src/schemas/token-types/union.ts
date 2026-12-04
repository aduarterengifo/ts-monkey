import { Schema } from "effect";

import { FiniteTokenType, finiteTokenTypeSchema } from "./finite";
import { InfiniteTokenType, infiniteTokenTypeSchema } from "./infinite";

export const tokenTypeSchema = Schema.Union([
	finiteTokenTypeSchema,
	infiniteTokenTypeSchema,
]);

export type TokenType = typeof tokenTypeSchema.Type;

export const TokenType = { ...FiniteTokenType, ...InfiniteTokenType };
