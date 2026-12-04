import type { Exp } from "@/schemas/nodes/exps/union";

export type PrefixParseFunction = () => Exp;
export type InfixParseFunction = (exp: Exp) => Exp;
