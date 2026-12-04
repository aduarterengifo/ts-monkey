import { Schema } from "effect";

const fields = {
	// Math builtins like `ln(0)` produce `-Infinity`, so non-finite numbers are valid runtime values.
	// @effect-diagnostics-next-line schemaNumber:off
	value: Schema.Number,
};

export interface IntegerObj extends Schema.Struct.Type<typeof fields> {
	readonly _tag: "IntegerObj";
}

export const IntegerObj = Schema.TaggedStruct("IntegerObj", {
	...fields,
});

export const intObjEq = Schema.toEquivalence(IntegerObj);

export const ZERO = IntegerObj.make({ value: 0 });
export const ONE = IntegerObj.make({ value: 1 });
