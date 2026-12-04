import { Schema } from "effect";
import {
	type InfixOperator,
	infixOperatorSchema,
} from "@/schemas/infix-operator";
import { type Token, tokenSchema } from "@/schemas/token/unions/all";
import { Exp } from "./union";

export type InfixExp = {
	readonly _tag: "InfixExp";
	readonly token: Token;
	readonly operator: InfixOperator;
	readonly left: Exp;
	readonly right: Exp;
};

export const InfixExp = Schema.TaggedStruct("InfixExp", {
	token: tokenSchema,
	operator: infixOperatorSchema,
	left: Schema.suspend((): Schema.Codec<Exp> => Exp),
	right: Schema.suspend((): Schema.Codec<Exp> => Exp),
});

export const OpInfixExp = (op: InfixOperator) => (left: Exp) => (right: Exp) =>
	InfixExp.make({
		token: {
			_tag: op,
			literal: op,
		},
		operator: op,
		left,
		right,
	});
