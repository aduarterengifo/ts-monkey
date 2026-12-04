import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestHost } from "effect/ui/testing";
import { Repl } from "./App";

it.effect(
	"keeps bindings across commands and recovers after invalid input",
	() =>
		Effect.gen(function* () {
			const root = yield* TestHost.mount(Repl, {});
			const submit = Effect.fnUntraced(function* (input: string) {
				root.send({ _tag: "Edited", text: `>> ${input}\n` });
				yield* TestHost.settle;
				return root.model()?.text;
			});
			expect(yield* submit("let a = 40;")).toMatch(/null\n>>$/);
			expect(yield* submit("let = ;")).toContain("Expected");
			expect(yield* submit("return a + 1;")).toMatch(/41\n>>$/);
			expect(yield* submit("ClEaR")).toBe(">>");
			root.send({ _tag: "ResetPrompt" });
			yield* TestHost.settle;
			expect(root.model()?.text).toBe("\n>>");
			expect(yield* submit("a + 2;")).toMatch(/42\n>>$/);
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
);
