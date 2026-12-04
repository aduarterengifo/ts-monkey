import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Console, Effect } from "effect";
import { Terminal } from "effect/Terminal";
import { Argument, Command } from "effect/cli";
import { Eval } from "./evaluator";
import { objInspect } from "./object";
import { createEnvironment } from "./object/environment";
import { Parser } from "./parser";
import { PROMPT } from "./repl/constants";

const topLevel = Command.make("hello-world", {}, () =>
	Console.log("Hello friend, welcome to the Monkey programming language"),
);

const text = Argument.String("text");

const echoCommand = Command.make("echo", { text }, ({ text }) =>
	Console.log(text),
);

const replCommand = Command.make("repl", {}, () =>
	Effect.gen(function* () {
		const terminal = yield* Terminal;
		const env = createEnvironment();
		while (true) {
			yield* terminal.display(`${PROMPT}`);
			const input = yield* terminal.readLine;
			const parser = yield* Parser;
			yield* parser.init(input);
			const program = yield* parser.parseProgram;
			const evaluation = yield* Eval(program)(env);
			yield* Console.log(objInspect(evaluation));
		}
	}),
);

const command = topLevel.pipe(
	Command.withSubcommands([echoCommand, replCommand]),
);

const cli = Command.run(command, {
	version: "1.0.0",
});

cli.pipe(
	Effect.provide([Parser.Default, BunServices.layer]),
	BunRuntime.runMain,
);
