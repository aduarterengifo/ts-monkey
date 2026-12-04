import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as fc from "fast-check";
import { nodeString } from "@/schemas/nodes/union";
import { TokenType } from "@/schemas/token-types/union";
import { Lexer } from "@/services/lexer";
import { Parser } from "@/services/parser";
import { keywords } from "@/services/tokens";
import { getExpFromProgram } from "../parse/helper";

// ---------------------------------------------------------------------------
// Lexer round-trip: printing a generated token stream (literals joined by
// spaces) and re-lexing it must recover the same tag/literal sequence. The
// generated stream is the independent oracle — it is built from token
// descriptors, never from the lexer's own output.
// ---------------------------------------------------------------------------

interface TokDesc {
	readonly src: string;
	readonly tag: string;
	readonly literal: string;
}

const intTok: fc.Arbitrary<TokDesc> = fc
	.integer({ min: 0, max: 99_999 })
	.map((n) => ({ src: String(n), tag: TokenType.INT, literal: String(n) }));

// Only non-keyword identifiers, so the expected tag is always IDENT.
const identTok: fc.Arbitrary<TokDesc> = fc
	.constantFrom("x", "y", "foo", "bar", "result", "abc", "_tmp", "add")
	.map((s) => ({ src: s, tag: TokenType.IDENT, literal: s }));

const keywordEntries = Object.entries(keywords) as ReadonlyArray<
	readonly [string, string]
>;
const kwTok: fc.Arbitrary<TokDesc> = fc
	.constantFrom(...keywordEntries)
	.map(([src, tag]) => ({ src, tag, literal: src }));

// Every symbol's literal equals its source text (per the lexer's newToken).
const symbols: ReadonlyArray<readonly [string, string]> = [
	["=", TokenType.ASSIGN],
	["+", TokenType.PLUS],
	["-", TokenType.MINUS],
	["/", TokenType.SLASH],
	["*", TokenType.ASTERISK],
	["!", TokenType.BANG],
	["<", TokenType.LT],
	[">", TokenType.GT],
	["(", TokenType.LPAREN],
	[")", TokenType.RPAREN],
	["{", TokenType.LBRACE],
	["}", TokenType.RBRACE],
	["[", TokenType.LBRACKET],
	["]", TokenType.RBRACKET],
	[",", TokenType.COMMA],
	[";", TokenType.SEMICOLON],
	["==", TokenType.EQ],
	["!=", TokenType.NOT_EQ],
	["**", TokenType.EXPONENT],
];
const symTok: fc.Arbitrary<TokDesc> = fc
	.constantFrom(...symbols)
	.map(([src, tag]) => ({ src, tag, literal: src }));

const tokArb: fc.Arbitrary<TokDesc> = fc.oneof(intTok, identTok, kwTok, symTok);
const streamArb = fc.array(tokArb, { minLength: 1, maxLength: 24 });

// ---------------------------------------------------------------------------
// Parser precedence / round-trip: `nodeString` fully parenthesizes infix
// nodes, so re-parsing that output must yield the identical string. A parser
// that mis-grouped by precedence would produce a different parenthesization on
// the second pass; idempotence pins the grouping down.
// ---------------------------------------------------------------------------

const term = fc.integer({ min: 0, max: 12 });
const op = fc.constantFrom("+", "-", "*", "<", ">", "==", "!=");
const flatExpr: fc.Arbitrary<string> = fc
	.tuple(term, fc.array(fc.tuple(op, term), { minLength: 1, maxLength: 6 }))
	.map(
		([first, rest]) =>
			String(first) + rest.map(([o, t]) => ` ${o} ${t}`).join(""),
	);

describe("property: lexer print/lex round-trip", () => {
	it("recovers the generated token stream", () =>
		fc.assert(
			fc.asyncProperty(fc.tuple(streamArb), ([toks]) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const src = toks.map((t) => t.src).join(" ");
							const lexer = yield* Lexer;
							yield* lexer.init(src);
							for (const t of toks) {
								const token = yield* lexer.nextToken;
								expect(token._tag).toBe(t.tag);
								expect(token.literal).toBe(t.literal);
							}
							const eof = yield* lexer.nextToken;
							expect(eof._tag).toBe(TokenType.EOF);
						}).pipe(Effect.provide(Lexer.Default)),
					).pipe(Effect.asVoid),
				),
			),
		));
});

describe("property: parser precedence round-trip", () => {
	it("nodeString is idempotent", () =>
		fc.assert(
			fc.asyncProperty(fc.tuple(flatExpr), ([input]) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const exp = yield* getExpFromProgram(input);
							const once = nodeString(exp);
							const reparsed = yield* getExpFromProgram(once);
							expect(nodeString(reparsed)).toBe(once);
						}).pipe(Effect.provide(Parser.Default)),
					).pipe(Effect.asVoid),
				),
			),
		));
});
