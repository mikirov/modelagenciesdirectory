import path from "node:path";
import type { FullResult, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";

/**
 * For CI, whose logs anyone can read. Playwright's own reporters print page contents, and staging
 * holds real people's names, so this one prints only test names, places in the code and the kind of failure.
 */
export default class PublicReporter implements Reporter {
  private suite!: Suite;

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
    console.log(`Running ${suite.allTests().length} tests on staging`);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const mark = result.status === "skipped" ? "skip" : result.status === test.expectedStatus ? "ok  " : "FAIL";
    console.log(`${mark} ${this.title(test)} (${Math.round(result.duration / 1000)}s${result.retry ? `, retry ${result.retry}` : ""})`);
    if (mark !== "FAIL") return;
    for (const error of result.errors) {
      const place = error.location ? `${path.relative(process.cwd(), error.location.file)}:${error.location.line}` : "no place in the code";
      console.log(`     ${place}: ${this.kind(error.message ?? "")}`);
    }
  }

  onEnd(result: FullResult) {
    const count = (outcome: string) => this.suite.allTests().filter((test) => test.outcome() === outcome).length;
    console.log(`\n${result.status}: ${count("expected")} passed, ${count("flaky")} passed on retry, ${count("unexpected")} failed, ${count("skipped")} skipped`);
  }

  private title(test: TestCase) {
    return `${path.relative(process.cwd(), test.location.file)} › ${test.title}`;
  }

  private kind(message: string) {
    const plain = message.replace(/\u001b\[[0-9;]*m/g, "");
    return plain.match(/expect\([^)]*\)(?:\.\w+)+\([^)]*\) failed|Test timeout of \d+ms exceeded|strict mode violation|Timeout \d+ms exceeded|net::\w+/)?.[0] ?? "failed";
  }
}
