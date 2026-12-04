import { Schema } from "effect";

import { tokenTypeSchema } from "@/schemas/token-types/union";

export const tokenSchema = Schema.Struct({
	_tag: tokenTypeSchema,
	literal: Schema.Union([Schema.String, Schema.Finite]),
});

export type Token = typeof tokenSchema.Type;
