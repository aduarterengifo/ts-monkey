import { Effect } from "effect";
import nerdamer from "nerdamer-prime";

nerdamer.setFunction("g(y)=y^3");

const e = nerdamer("diff(2 * g(x) + x,x)");

const b = nerdamer("diff(x^2+2*(cos(x)+x*x),x)");

Effect.runSync(
	Effect.gen(function* () {
		yield* Effect.log(e.text());
		yield* Effect.log(b.text());
	}),
);
