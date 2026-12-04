import { Effect, Schema } from "effect";
import { IdentExp } from "@/schemas/nodes/exps/ident";
import { Obj, type ObjEncoded } from "@/schemas/objs/union";
import { objInspect } from ".";
import { builtins, builtinsKeySchema } from "./builtins";

export const get =
	(env: Environment) =>
	(key: string): Effect.Effect<Obj, Schema.SchemaError, never> =>
		Effect.gen(function* () {
			return (
				env.store[key] ??
				(env.outer
					? yield* get(env.outer)(key)
					: builtins[yield* Schema.decodeUnknownEffect(builtinsKeySchema)(key)])
			);
		});

export const set = (env: Environment) => (key: string, value: Obj) => {
	env.store[key] = value;
	return value;
};

export interface Environment {
	readonly outer: Environment | undefined;
	readonly store: Record<string, Obj>;
	readonly idents: readonly IdentExp[];
}

export interface EnvironmentEncoded {
	readonly outer: EnvironmentEncoded | undefined;
	readonly store: Record<string, ObjEncoded>;
	readonly idents: readonly IdentExp[];
}

export const Environment = Schema.Struct({
	store: Schema.Record(
		Schema.String,
		Schema.suspend((): Schema.Codec<Obj, ObjEncoded> => Obj),
	),
	idents: Schema.Array(IdentExp),
	outer: Schema.Union([
		Schema.suspend(
			(): Schema.Codec<Environment, EnvironmentEncoded> => Environment,
		),
		Schema.Undefined,
	]),
});

export const createEnvironment = (outer?: Environment) =>
	Environment.make({
		store: {},
		outer,
		idents: [],
	});

export const printStore = (env: Environment): string => {
	let output = "Environment Store:\n";
	for (const key in env.store) {
		if (key in env.store) {
			const value = env.store[key];
			if (value !== undefined) {
				output += `${key}: ${objInspect(value)}\n`;
			}
		}
	}

	if (env.outer) {
		output += "\nOuter Environment:\n";
		output += printStore(env.outer);
	}

	return output;
};
