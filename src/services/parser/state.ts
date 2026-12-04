import { Context, Effect, Layer, Ref } from "effect";
import type { Token } from "@/schemas/token/unions/all";
import { TokenType } from "../../schemas/token-types/union";

export class ParserState {
	getCurToken: Effect.Effect<Token>;
	getPeekToken: Effect.Effect<Token>;
	setCurToken: (newCurToken: Token) => Effect.Effect<void>;
	setPeekToken: (newPeekToken: Token) => Effect.Effect<void>;
	getCurTokenHistory: Effect.Effect<Token[]>;
	saveToCurTokenHistory: (token: Token) => Effect.Effect<void>;
	getPeekTokenHistory: Effect.Effect<Token[]>;
	saveToPeekTokenHistory: (token: Token) => Effect.Effect<void>;
	setCurTokenAndSave: (newCurToken: Token) => Effect.Effect<void>;
	setPeekTokenAndSave: (newPeekToken: Token) => Effect.Effect<void>;
	resetHistory: Effect.Effect<void>;

	private curToken: Ref.Ref<Token>;
	private peekToken: Ref.Ref<Token>;
	private curTokenHistory: Ref.Ref<Token[]>;
	private peekTokenHistory: Ref.Ref<Token[]>;

	constructor(
		curToken: Ref.Ref<Token>,
		peekToken: Ref.Ref<Token>,
		curTokenHistory: Ref.Ref<Token[]>,
		peekTokenHistory: Ref.Ref<Token[]>,
	) {
		this.curToken = curToken;
		this.peekToken = peekToken;
		this.curTokenHistory = curTokenHistory;
		this.peekTokenHistory = peekTokenHistory;
		this.getCurToken = Ref.get(this.curToken);
		this.getPeekToken = Ref.get(this.peekToken);
		this.setCurToken = (newCurToken) => Ref.set(this.curToken, newCurToken);
		this.setPeekToken = (newPeekToken) => Ref.set(this.peekToken, newPeekToken);
		this.getCurTokenHistory = Ref.get(this.curTokenHistory);
		this.getPeekTokenHistory = Ref.get(this.peekTokenHistory);
		// Interpretability. The histories are append-only for the duration of one
		// parse and are pushed in place: copying them on every token would make a
		// parse quadratic in the number of tokens.
		this.saveToCurTokenHistory = (curToken) =>
			Ref.update(curTokenHistory, (history) => {
				history.push(curToken);
				return history;
			});
		this.saveToPeekTokenHistory = (peekToken) =>
			Ref.update(peekTokenHistory, (history) => {
				history.push(peekToken);
				return history;
			});
		this.setCurTokenAndSave = (newCurToken) =>
			Effect.gen(function* () {
				yield* Ref.set(curToken, newCurToken);
				yield* Ref.update(curTokenHistory, (history) => {
					history.push(newCurToken);
					return history;
				});
			});
		this.setPeekTokenAndSave = (newPeekToken) =>
			Effect.gen(function* () {
				yield* Ref.set(peekToken, newPeekToken);
				yield* Ref.update(peekTokenHistory, (history) => {
					history.push(newPeekToken);
					return history;
				});
			});
		// Dropped at the start of a parse, never mid-parse, so the story of a
		// completed parse stays readable and consecutive parses don't bleed together.
		this.resetHistory = Effect.gen(function* () {
			yield* Ref.set(curTokenHistory, []);
			yield* Ref.set(peekTokenHistory, []);
		});
	}

	static make = () =>
		Effect.gen(function* () {
			const curToken = yield* Ref.make({
				_tag: TokenType.ILLEGAL,
				literal: "",
			} as Token);

			const peekToken = yield* Ref.make({
				_tag: TokenType.ILLEGAL,
				literal: "",
			} as Token);

			const curTokenHistory = yield* Ref.make<Token[]>([]);
			const peekTokenHistory = yield* Ref.make<Token[]>([]);
			return new ParserState(
				curToken,
				peekToken,
				curTokenHistory,
				peekTokenHistory,
			);
		});
}

export class ParserStateService extends Context.Service<
	ParserStateService,
	ParserState
>()("monkey/ParserStateService") {
	static readonly Default = Layer.effect(this, ParserState.make());
}
