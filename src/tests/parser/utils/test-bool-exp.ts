import { Effect } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import { type BoolExp, BoolExpEq } from "@/schemas/nodes/exps/boolean";
import { nativeToExp } from "@/schemas/nodes/exps/union";

export const testBoolExp = (boolExp: BoolExp, value: boolean) =>
	Effect.gen(function* () {
		return !BoolExpEq(boolExp, nativeToExp(value))
			? yield* new KennethParseError({
					message: `boolExp not equal ${boolExp.value} !== ${value}`,
				})
			: undefined;
	});
