import { Context, Effect, Layer, Match, Schema } from "effect";
import { IndexExp } from "@/schemas/nodes/exps";
import { ArrayExp } from "@/schemas/nodes/exps/array";
import { BoolExp } from "@/schemas/nodes/exps/boolean";
import { CallExp } from "@/schemas/nodes/exps/call";
import { FuncExp } from "@/schemas/nodes/exps/function";
import { IdentExp } from "@/schemas/nodes/exps/ident";
import { IfExp } from "@/schemas/nodes/exps/if";
import { InfixExp } from "@/schemas/nodes/exps/infix";
import { IntExp } from "@/schemas/nodes/exps/int";
import { PrefixExp } from "@/schemas/nodes/exps/prefix";
import { StrExp } from "@/schemas/nodes/exps/str";
import type { Exp } from "@/schemas/nodes/exps/union";
import { Program } from "@/schemas/nodes/program";
import { BlockStmt } from "@/schemas/nodes/stmts/block";
import { ExpStmt } from "@/schemas/nodes/stmts/exp";
import { LetStmt } from "@/schemas/nodes/stmts/let";
import { ReturnStmt } from "@/schemas/nodes/stmts/return";
import type { Stmt } from "@/schemas/nodes/stmts/union";
import type { Token } from "@/schemas/token/unions/all";
import { TokenType } from "@/schemas/token-types/union";
import { KennethParseError } from "../../errors/kenneth/parse";
import { infixOperatorSchema } from "../../schemas/infix-operator";
import type { FnToken } from "../../schemas/token/function-literal";
import { type IdentToken, identTokenSchema } from "../../schemas/token/ident";
import type { IfToken } from "../../schemas/token/if";
import type { IntToken } from "../../schemas/token/int";
import { letTokenSchema } from "../../schemas/token/let";
import { returnTokenSchema } from "../../schemas/token/return";
import type { StringToken } from "../../schemas/token/string";
import type { BoolToken } from "../../schemas/token/unions/boolean";
import {
	type InfixParseFnToken,
	infixParseFnTokenSchema,
} from "../../schemas/token/unions/parse-fn/infix";
import {
	type PrefixParseFnToken,
	prefixParseFnTokenSchema,
} from "../../schemas/token/unions/parse-fn/prefix";
import type { PrefixToken } from "../../schemas/token/unions/prefix";
import { Lexer } from "../lexer";
import { constantFoldingOverStmt } from "./constant-folding";
import {
	LOWEST,
	PREFIX,
	type Precedence,
	tokenTypeToPrecedenceMap,
} from "./precedence";
import { ParserStateService } from "./state";

export class Parser extends Context.Service<Parser>()("monkey/Parser", {
	make: Effect.gen(function* () {
		const {
			getCurToken,
			getPeekToken,
			setCurTokenAndSave,
			setPeekTokenAndSave,
			getCurTokenHistory,
			getPeekTokenHistory,
			resetHistory,
		} = yield* ParserStateService;
		const lexer = yield* Lexer;

		const nextToken = Effect.gen(function* () {
			yield* setCurTokenAndSave(yield* getPeekToken);
			yield* setPeekTokenAndSave(yield* lexer.nextToken);
		});

		// Both the lexer and parser interpretability histories are scoped to a single
		// input: dropping them here keeps the story reported by getLexerStory /
		// getParserStory about this parse alone.
		const init = Effect.fnUntraced(function* (input: string) {
			yield* resetHistory;
			yield* lexer.init(input);
			yield* nextToken;
			yield* nextToken;
		});

		const tokenIs = (token: Token, tokenType: TokenType) =>
			token._tag === tokenType;

		const peekTokenIs = (tokenType: TokenType) =>
			getPeekToken.pipe(
				Effect.map((peekToken) => tokenIs(peekToken, tokenType)),
			);

		const curTokenIs = (tokenType: TokenType) =>
			getCurToken.pipe(Effect.map((curToken) => tokenIs(curToken, tokenType)));

		const parseIdentifier = (curToken: IdentToken) =>
			Schema.decodeEffect(identTokenSchema)(curToken).pipe(
				Effect.map((identToken) =>
					IdentExp.make({ token: identToken, value: identToken.literal }),
				),
			);

		const parseIntegerLiteral = (curToken: IntToken) =>
			Effect.succeed(
				IntExp.make({ token: curToken, value: Number(curToken.literal) }),
			);

		const parseBooleanLiteral = (curToken: BoolToken) =>
			curTokenIs(TokenType.TRUE).pipe(
				Effect.map((value) =>
					BoolExp.make({
						token: curToken,
						value,
					}),
				),
			);

		const parseGroupedExpression = (_curToken: Token) =>
			Effect.gen(function* () {
				yield* nextToken;

				const expression = yield* parseExpression(LOWEST);

				// framework handles errors
				yield* expectPeek(TokenType.RPAREN);

				return expression;
			});

		const parseBlockStatement = Effect.gen(function* () {
			const curToken = yield* getCurToken;

			yield* nextToken;

			const stmts: Stmt[] = [];

			while (
				!(yield* curTokenIs(TokenType.RBRACE)) &&
				!(yield* curTokenIs(TokenType.EOF))
			) {
				stmts.push(yield* parseStatement(yield* getCurToken));
				yield* nextToken;
			}

			return BlockStmt.make({ token: curToken, statements: stmts });
		});

		const parseIfExpression = (curToken: IfToken) =>
			Effect.gen(function* () {
				yield* expectPeek(TokenType.LPAREN);

				yield* nextToken;

				const condition = yield* parseExpression(LOWEST);
				yield* expectPeek(TokenType.RPAREN);
				yield* expectPeek(TokenType.LBRACE);

				const consequence = yield* parseBlockStatement;

				let alternative: BlockStmt | undefined;

				if (yield* peekTokenIs(TokenType.ELSE)) {
					yield* nextToken;

					yield* expectPeek(TokenType.LBRACE);

					alternative = yield* parseBlockStatement;
				}
				return IfExp.make({
					token: curToken,
					condition,
					consequence,
					alternative,
				});
			});

		const parseFunctionParameters = Effect.gen(function* () {
			const identifiers: IdentExp[] = [];
			if (yield* peekTokenIs(TokenType.RPAREN)) {
				yield* nextToken;
				return identifiers;
			}

			yield* nextToken;
			const identToken = yield* Schema.decodeUnknownEffect(identTokenSchema)(
				yield* getCurToken,
			);
			const identExp = IdentExp.make({
				token: identToken,
				value: identToken.literal,
			});
			identifiers.push(identExp);

			while (yield* peekTokenIs(TokenType.COMMA)) {
				yield* nextToken;
				yield* nextToken;
				const identToken = yield* Schema.decodeUnknownEffect(identTokenSchema)(
					yield* getCurToken,
				);
				const identExp = IdentExp.make({
					token: identToken,
					value: identToken.literal,
				});
				identifiers.push(identExp);
			}

			yield* expectPeek(TokenType.RPAREN);

			return identifiers;
		});

		const parseFunctionLiteral = (curToken: FnToken) =>
			Effect.gen(function* () {
				yield* expectPeek(TokenType.LPAREN);
				const parameters = yield* parseFunctionParameters;
				yield* expectPeek(TokenType.LBRACE);

				return FuncExp.make({
					token: curToken,
					parameters,
					body: yield* parseBlockStatement,
				});
			});

		const parseStringLiteral = (curToken: StringToken) =>
			Effect.succeed(StrExp.make({ token: curToken, value: curToken.literal }));

		const parseExpressionList = (end: TokenType) =>
			Effect.gen(function* () {
				if (yield* peekTokenIs(end)) {
					yield* nextToken;
					return [];
				}

				yield* nextToken;
				const list = [yield* parseExpression(LOWEST)];

				while (yield* peekTokenIs(TokenType.COMMA)) {
					yield* nextToken;
					yield* nextToken;
					list.push(yield* parseExpression(LOWEST));
				}

				yield* expectPeek(end);

				return list;
			});

		const parseArrayExp = () =>
			Effect.all([getCurToken, parseExpressionList(TokenType.RBRACKET)]).pipe(
				Effect.map(([token, elements]) => ArrayExp.make({ token, elements })),
			);

		const parseIndexExp = (left: Exp) =>
			Effect.gen(function* () {
				const token = yield* getCurToken;
				yield* nextToken;
				const index = yield* parseExpression(LOWEST);

				yield* expectPeek(TokenType.RBRACKET);

				return IndexExp.make({ left, token, index });
			});

		// from the perpective of match _tags but this still I still need to hand make.
		// normalize with current naming conventions
		// I feel like I can go stricter with types but
		// I don't want to mess up the whole exp that will turn into something that you will be ok with false negatives
		// Plain switch over the token tag rather than Match.value over the recursive
		// token union, whose v4 typings collapse the matcher channel to `never`.
		const getPrefixParseFunction = Effect.fnUntraced(function* (
			token: PrefixParseFnToken,
		) {
			switch (token._tag) {
				case TokenType.IDENT:
					return yield* parseIdentifier(token);
				case TokenType.INT:
					return yield* parseIntegerLiteral(token);
				case TokenType.IF:
					return yield* parseIfExpression(token);
				case TokenType.FUNCTION:
					return yield* parseFunctionLiteral(token);
				case TokenType.TRUE:
				case TokenType.FALSE:
					return yield* parseBooleanLiteral(token);
				case TokenType.BANG:
				case TokenType.MINUS:
					return yield* parsePrefixExpression(token);
				case TokenType.STRING:
					return yield* parseStringLiteral(token);
				case TokenType.LPAREN:
					return yield* parseGroupedExpression(token);
				case TokenType.LBRACKET:
					return yield* parseArrayExp();
				default:
					return yield* new KennethParseError({
						message: `no prefix parse function for ${(token as { _tag: string })._tag}`,
					});
			}
		});

		const parseExpression = (
			precendence: Precedence,
		): Effect.Effect<Exp, Schema.SchemaError | KennethParseError, never> =>
			Effect.gen(function* () {
				const curToken = yield* getCurToken;
				const prefixParseFnToken = yield* Schema.decodeUnknownEffect(
					prefixParseFnTokenSchema,
				)(curToken);
				const prefix = yield* getPrefixParseFunction(prefixParseFnToken);
				let leftExp = prefix;

				while (
					!(yield* peekTokenIs(TokenType.SEMICOLON)) &&
					precendence < (yield* peekPrecedence)
				) {
					const peekToken = yield* getPeekToken;

					const infixParseFnToken = yield* Schema.decodeUnknownEffect(
						infixParseFnTokenSchema,
					)(peekToken);

					const infix = yield* getInfixParseFunction(infixParseFnToken);

					yield* nextToken;

					leftExp = yield* infix(leftExp);
				}

				return leftExp;
			});

		// the correct way, would be for curToken to be provided as an argument, that way the types would FLOW.
		// in the current setup, I believe I am getting curToken *twice*.
		const parsePrefixExpression = Effect.fnUntraced(function* (
			curToken: PrefixToken,
		) {
			yield* nextToken;

			const prefixExpression = PrefixExp.make({
				token: curToken,
				operator: curToken.literal,
				right: yield* parseExpression(PREFIX),
			});

			return prefixExpression;
		});

		const expectPeek = Effect.fnUntraced(function* (tokenType: TokenType) {
			const peekToken = yield* getPeekToken;

			yield* Schema.decodeEffect(Schema.Literal(tokenType))(peekToken._tag);

			yield* nextToken;
		});

		const parseCallExpression = (fn: Exp) =>
			Effect.gen(function* () {
				return CallExp.make({
					token: yield* getCurToken,
					fn,
					args: yield* parseExpressionList(TokenType.RPAREN),
				});
			});

		const infixParseFnMatch = Match.fn(
			(token: InfixParseFnToken) => token,
		).pipe(
			Match.tag(TokenType.PLUS, () => parseInfixExpressions),
			Match.tag(TokenType.MINUS, () => parseInfixExpressions),
			Match.tag(TokenType.SLASH, () => parseInfixExpressions),
			Match.tag(TokenType.ASTERISK, () => parseInfixExpressions),
			Match.tag(TokenType.EQ, () => parseInfixExpressions),
			Match.tag(TokenType.NOT_EQ, () => parseInfixExpressions),
			Match.tag(TokenType.LT, () => parseInfixExpressions),
			Match.tag(TokenType.GT, () => parseInfixExpressions),
			Match.tag(TokenType.EXPONENT, () => parseInfixExpressions),
			Match.tag(TokenType.LPAREN, () => parseCallExpression),
			Match.tag(TokenType.LBRACKET, () => parseIndexExp),
			Match.exhaustive,
		);

		const getInfixParseFunction = (token: InfixParseFnToken) =>
			Effect.succeed(infixParseFnMatch(token));

		const parseLetStatement = Effect.gen(function* () {
			const curToken = yield* getCurToken;
			const letToken =
				yield* Schema.decodeUnknownEffect(letTokenSchema)(curToken);
			yield* nextToken;

			const identToken = yield* Schema.decodeUnknownEffect(identTokenSchema)(
				yield* getCurToken,
			); // grosss

			const identifier = IdentExp.make({
				token: identToken as IdentToken,
				value: identToken.literal,
			});

			yield* expectPeek(TokenType.ASSIGN);

			yield* nextToken;

			const value = yield* parseExpression(LOWEST);

			if (yield* peekTokenIs(TokenType.SEMICOLON)) {
				yield* nextToken;
			}

			return LetStmt.make({ name: identifier, token: letToken, value });
		});

		const parseReturnStatement = Effect.gen(function* () {
			const curToken = yield* getCurToken;
			const returnToken =
				yield* Schema.decodeUnknownEffect(returnTokenSchema)(curToken);
			yield* nextToken;

			const returnValue = yield* parseExpression(LOWEST);

			if (yield* peekTokenIs(TokenType.SEMICOLON)) {
				yield* nextToken;
			}

			return ReturnStmt.make({ token: returnToken, value: returnValue });
		});

		const parseExpressionStatement = Effect.gen(function* () {
			const curToken = yield* getCurToken;
			const expStmt = ExpStmt.make({
				token: curToken,
				expression: yield* parseExpression(LOWEST),
			});

			if (yield* peekTokenIs(TokenType.SEMICOLON)) {
				yield* nextToken;
			}

			return expStmt;
		});

		const statementParserMatch = Match.fn((curToken: Token) => curToken).pipe(
			Match.when({ _tag: TokenType.LET }, () => parseLetStatement),
			Match.when({ _tag: TokenType.RETURN }, () => parseReturnStatement),
			Match.orElse(() => parseExpressionStatement),
		);

		const parseStatement = (curToken: Token) => statementParserMatch(curToken);

		const parseProgramImpl = Effect.gen(function* () {
			const statements: Stmt[] = [];

			let curToken = yield* getCurToken;
			while (curToken._tag !== TokenType.EOF) {
				const stmt = yield* parseStatement(curToken);
				statements.push(stmt);
				yield* nextToken;
				curToken = yield* getCurToken;
			}
			const program = Program.make({ token: curToken, statements });
			return program;
		});

		const parseProgram = parseProgramImpl.pipe(
			Effect.withSpan("parser.parseProgram"),
		);

		const parseProgramOptimized = Effect.gen(function* () {
			const program = yield* parseProgramImpl;
			const statements = yield* Effect.forEach(
				program.statements,
				constantFoldingOverStmt,
			);
			return Program.make({ token: program.token, statements });
		}).pipe(Effect.withSpan("parser.parseProgramOptimized"));

		const getPrecedence = (token: Token) =>
			tokenTypeToPrecedenceMap.get(token._tag) ?? LOWEST;

		const curPrecedence = Effect.gen(function* () {
			const curToken = yield* getCurToken;
			return getPrecedence(curToken);
		});

		const peekPrecedence = Effect.gen(function* () {
			const peekToken = yield* getPeekToken;
			return getPrecedence(peekToken);
		});

		const parseInfixExpressions = (left: Exp) =>
			Effect.gen(function* () {
				const curToken = yield* getCurToken;
				const precedence = yield* curPrecedence;
				yield* nextToken;

				const right = yield* parseExpression(precedence);

				const operator = yield* Schema.decodeUnknownEffect(infixOperatorSchema)(
					curToken.literal,
				);

				return InfixExp.make({ token: curToken, left, operator, right });
			});

		const getParserStory = Effect.gen(function* () {
			return {
				curTokenHistory: yield* getCurTokenHistory,
				peekTokenHistory: yield* getPeekTokenHistory,
			};
		});

		return {
			init,
			parseProgram,
			parseProgramOptimized,
			getLexerStory: lexer.getStory,
			getParserStory,
		};
	}),
}) {
	static readonly Default = Layer.effect(Parser)(Parser.make).pipe(
		Layer.provide(Lexer.Default),
		Layer.provide(ParserStateService.Default),
	);
}
