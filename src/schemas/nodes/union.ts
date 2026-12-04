import { Data, Match, Schema } from "effect";
import { Exp } from "./exps/union";
import { Program } from "./program";

import { Stmt } from "./stmts/union";

export type KNode = Exp | Stmt | Program;
export const kNodeSchema = Schema.Union([Exp, Stmt, Program]);

export const { $is: isKNode, $match: matchKnode } = Data.taggedEnum<KNode>();

export const tokenLiteral = Match.fn((node: KNode) => node).pipe(
	Match.tag("Program", (program) => {
		const first = program.statements[0];
		return first ? `${first.token.literal}` : "";
	}),
	Match.orElse((other) => `${other.token.literal}`),
);

const encodePrettyJson = Schema.encodeSync(
	Schema.fromJsonString(Schema.Unknown, { space: 2 }),
);

export const prettyNode = (node: KNode): string => encodePrettyJson(node);

export const nodeString: (node: KNode) => string = Match.fn(
	(node: KNode) => node,
).pipe(
	Match.tag(
		"CallExp",
		(callExp) =>
			`${nodeString(callExp.fn)}(${callExp.args.map((arg) => nodeString(arg)).join(", ")})`,
	),
	Match.tag(
		"FuncExp",
		(funcExp) => `
			${funcExp.token.literal}
			(
			${funcExp.parameters.map((param) => nodeString(param)).join(", ")}
			)
			${nodeString(funcExp.body)}
			`,
	),
	Match.tag("IfExp", (ifExp) => {
		const res: string = `
			if
			${nodeString(ifExp.condition)}

			${nodeString(ifExp.consequence)}
			`;
		return ifExp.alternative
			? `${res}
				else
				${nodeString(ifExp.alternative)}
				`
			: res;
	}),
	Match.tag(
		"InfixExp",
		(infixExp) =>
			`(${nodeString(infixExp.left)} ${infixExp.operator} ${nodeString(infixExp.right)})`,
	),
	Match.tag(
		"PrefixExp",
		(prefixExp) => `(${prefixExp.operator}${nodeString(prefixExp.right)})`,
	),
	Match.tag("IdentExp", (identExp) => identExp.value),
	Match.tag(
		"ArrayExp",
		(arrayExp) => `[${arrayExp.elements.map((e) => nodeString(e)).join(", ")}]`,
	),
	Match.tag(
		"IndexExp",
		({ left, index }) => `(${nodeString(left)}[${nodeString(index)}])`,
	),
	Match.tag("BlockStmt", (blockStmt) =>
		blockStmt.statements.map((stmt) => nodeString(stmt)).join("\n"),
	),
	Match.tag("ExpStmt", (expStmt) => nodeString(expStmt.expression)),
	Match.tag(
		"LetStmt",
		(letStmt) =>
			`${letStmt.token.literal} ${nodeString(letStmt.name)} = ${nodeString(letStmt.value)};`,
	),
	Match.tag(
		"ReturnStmt",
		(returnStmt) =>
			`${returnStmt.token.literal} ${nodeString(returnStmt.value)};`,
	),
	Match.tag("Program", (program) =>
		program.statements.map((statement) => nodeString(statement)).join(""),
	),
	Match.orElse((other) => tokenLiteral(other)),
);
