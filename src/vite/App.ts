import { Effect, Layer, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Evaluator } from "../services/evaluator";
import { objInspect } from "../services/object";
import { createEnvironment } from "../services/object/environment";
import { examples } from "./examples";

const prompt = ">>";
const Message = UiSchema.TaggedEnum({
	Edited: { text: Schema.String },
	ResetPrompt: {},
	Evaluated: { output: Schema.String },
});

class Interpret extends Command.Service<Interpret>()(
	"@nix-configs/monkey/Interpret",
	{
		args: { input: Schema.String },
		success: Message,
		mode: "switch",
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const evaluator = yield* Evaluator;
			const environment = createEnvironment();
			return ({ input }) =>
				evaluator.runAndInterpret(input, environment).pipe(
					Effect.match({
						onFailure: (error) => Message.Evaluated({ output: error.message }),
						onSuccess: ({ evaluation }) =>
							Message.Evaluated({ output: objInspect(evaluation) }),
					}),
				);
		}),
	);
}

export const Repl = Html.component({
	name: "MonkeyRepl",
	model: Schema.Struct({ text: Schema.String }),
	message: Message,
})
	.make({
		init: () => ({ text: prompt }),
		update: {
			Edited: ($, { text }) => {
				if (!text.endsWith("\n")) return $.evolve({ text });
				const input = text
					.substring(text.lastIndexOf(prompt) + prompt.length)
					.trim();
				if (input.toLowerCase() === "clear")
					return $.evolve({ text: prompt }).run(Command.interrupt(Interpret));
				return $.evolve({ text }).run(Interpret.make({ input }));
			},
			ResetPrompt: ($) => $.evolve({ text: `\n${prompt}` }),
			Evaluated: ($, { output }) =>
				$.evolve({
					text: (previous) => previous + output + "\n" + prompt,
				}),
		},
		view: (h, model) =>
			h.div.class("grid place-items-center h-screen").children(
				h.div.class("relative w-[40ch] lg:w-[80ch]").children(
					h.label
						.attr("for", "monkey-repl")
						.class("flex flex-col items-start absolute -top-10 left-3")
						.children("ts-monkey repl"),
					h.textarea
						.attr("id", "monkey-repl")
						.class(
							"flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm resize-none h-80",
						)
						.value(model.text)
						.on(
							"keydown",
							({ ctrl, key }) =>
								ctrl && key === "c" ? Message.ResetPrompt() : undefined,
							{ preventDefault: true },
						)
						.on("input", ({ value }) => Message.Edited({ text: value })),
					h.div
						.class(
							"flex flex-col items-start w-full absolute top-90 left-0 h-40 overflow-y-scroll gap-2",
						)
						.children(
							...examples.map((example) =>
								h.button
									.key(example)
									.class("text-left pl-3 cursor-pointer")
									.attr("type", "button")
									.on(
										"click",
										Message.Edited({ text: `${prompt} ${example}\n` }),
									)
									.children(example),
							),
						),
				),
			),
	})
	.pipe(
		Component.provide(Interpret.layer.pipe(Layer.provide(Evaluator.Default))),
	);
