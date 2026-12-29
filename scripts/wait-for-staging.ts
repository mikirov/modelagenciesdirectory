/**
 * Waits until the staging address serves the deployment that Vercel built from GITHUB_SHA.
 * Vercel reports each deployment as a commit status, and every page names the deployment it came from.
 */
const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, VERCEL_BYPASS } = process.env;
if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !GITHUB_SHA || !VERCEL_BYPASS) throw new Error("GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA and VERCEL_BYPASS must be set.");
const STAGING_URL = process.env.STAGING_URL ?? "https://staging.modelagenciesdirectory.com";
const deadline = Date.now() + 20 * 60_000;

interface Status { context: string; state: string; target_url: string | null }

async function deploymentStatuses(): Promise<Status[]> {
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}/statuses?per_page=100`, {
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
  return (await response.json() as Status[]).filter((status) => status.context === "Vercel");
}

async function servedDeployment(): Promise<string | undefined> {
  const response = await fetch(`${STAGING_URL}/about`, { headers: { "x-vercel-protection-bypass": VERCEL_BYPASS! } });
  return (await response.text()).match(/data-dpl-id="dpl_([A-Za-z0-9]+)"/)?.[1];
}

while (Date.now() < deadline) {
  const statuses = await deploymentStatuses();
  const ready = statuses.filter((status) => status.state === "success").map((status) => status.target_url?.split("/").at(-1));
  const served = await servedDeployment();
  if (served && ready.includes(served)) {
    console.log(`Staging serves ${GITHUB_SHA.slice(0, 7)}.`);
    process.exit(0);
  }
  if (ready.length === 0 && statuses.some((status) => status.state === "failure" || status.state === "error")) {
    console.error("Vercel could not deploy this commit.");
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 10_000));
}
console.error("Staging did not serve this commit within 20 minutes.");
process.exit(1);
export {};
