import { Schema } from "effect";
import { BoolExp } from "../boolean";
import { IntExp } from "../int";
import { StrExp } from "../str";

export type ConstantExp = IntExp | StrExp | BoolExp;

export const ConstantExp = Schema.suspend((): Schema.Codec<ConstantExp> =>
	Schema.Union([IntExp, StrExp, BoolExp]),
);
