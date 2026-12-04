import { Effect } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import { type StrExp, StrExpEq } from "@/schemas/nodes/exps/str";
import { nativeToExp } from "@/schemas/nodes/exps/union";

export const testStrExp = (strExp: StrExp, value: string) =>
	Effect.gen(function* () {
		return !StrExpEq(strExp, nativeToExp(value))
			? yield* new KennethParseError({
					message: `strExp not equal ${strExp.value} !== ${value}`,
				})
			: undefined;
	});
