import * as NodeSdk from "@effect/opentelemetry/NodeSdk";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace";
import { Effect, type Layer, ManagedRuntime } from "effect";
import { Evaluator } from "@/services/evaluator";
import { objInspect } from "@/services/object";

// Create a program with tasks and subtasks

const NodeSdkLive = NodeSdk.layer(() => ({
	resource: { serviceName: "diff" },
	spanProcessor: new BatchSpanProcessor({ exporter: new OTLPTraceExporter() }),
}));

const program = (input: string) =>
	Effect.gen(function* () {
		const evaluator = yield* Evaluator;
		const returnValue = yield* evaluator.runAndInterpret(input);
		const evaluated = objInspect(returnValue.evaluation);
		return evaluated;
	});

void ManagedRuntime.make(
	Evaluator.Default as Layer.Layer<Evaluator, never, never>,
).runPromise(
	program("diff(fn(x) { sin(3 * x + 2) })(0)").pipe(
		Effect.provide(NodeSdkLive),
		Effect.catchCause(Effect.logInfo),
	),
);
