import { Effect, Match } from "effect";
import { KennethParseError } from "@/errors/kenneth/parse";
import { NULL } from "@/schemas/objs/null";
import type { Obj } from "@/schemas/objs/union";
import { isErrorObj, objInspect } from "@/services/object";

// TODO: this seems quite redundant

export const testIntegerObject = Match.fn(
	(obj: Obj, _expected: number) => obj,
).pipe(
	Match.tag("IntegerObj", (intObj, _obj, expected) =>
		Effect.fail(
			new KennethParseError({
				message: `expect obj.value to be ${expected}. got ${intObj.value}`,
			}),
		).pipe(Effect.when(Effect.sync(() => intObj.value !== expected))),
	),
	Match.orElse((other) =>
		Effect.fail(
			new KennethParseError({
				message: `obj is not an IntegerObj. got ${other._tag}`,
			}),
		),
	),
);

export const testStringObject = Match.fn(
	(obj: Obj, _expected: string) => obj,
).pipe(
	Match.tag("StringObj", (stringObj, _obj, expected) =>
		Effect.fail(
			new KennethParseError({
				message: `expect obj.value to be ${expected}. got ${stringObj.value}`,
			}),
		).pipe(Effect.when(Effect.sync(() => stringObj.value !== expected))),
	),
	Match.orElse((other) =>
		Effect.fail(
			new KennethParseError({
				message: `obj is not a string. got ${other._tag}`,
			}),
		),
	),
);

export const testBooleanObject = Match.fn(
	(obj: Obj, _expected: boolean) => obj,
).pipe(
	Match.tag("BooleanObj", (booleanObj, _obj, expected) =>
		Effect.fail(
			new KennethParseError({
				message: `expect obj.value to be ${expected}. got ${booleanObj.value}`,
			}),
		).pipe(Effect.when(Effect.sync(() => booleanObj.value !== expected))),
	),
	Match.orElse((other) =>
		Effect.fail(
			new KennethParseError({
				message: `obj is not a boolean. got ${other._tag}`,
			}),
		),
	),
);

export const testNullOject = (obj: Obj) =>
	obj !== NULL
		? Effect.fail(
				new KennethParseError({
					message: `obj is not NULL. got ${objInspect(obj)}`,
				}),
			)
		: Effect.void;

export const testErrorObject = (obj: Obj, expected: string) =>
	Effect.gen(function* () {
		if (!isErrorObj(obj)) {
			return yield* new KennethParseError({
				message: `obj is not an ErrorObj. got ${objInspect(obj)}`,
			});
		}
		if (obj.message !== expected) {
			return yield* new KennethParseError({
				message: `expect obj.message to be ${expected}. got ${obj.message}`,
			});
		}
		return true;
	});
