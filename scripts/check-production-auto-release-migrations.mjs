import fs from "node:fs";
import path from "node:path";
import {readRemoteAppliedMigrations,verifyRemoteMigrationPlan} from "./production-release-gate.mjs";

const fail=(message)=>{throw new Error("Production auto-release stopped: "+message);};
const [phase,responsePath,statePath]=process.argv.slice(2);
if(!["before","after"].includes(phase)||!responsePath||!statePath)fail("invalid invocation");
const source=fs.readdirSync(path.join(process.cwd(),"migrations")).filter(x=>x.endsWith(".sql")).sort();
const response=JSON.parse(fs.readFileSync(responsePath,"utf8"));
if(phase==="before"){
  const applied=readRemoteAppliedMigrations(response);
  if(applied.length>source.length)fail("remote history longer than source");
  const pending=source.slice(applied.length);
  // Auto deploy is code-only: never infer migration approval from remote state.
  if(pending.length!==0)fail("pending migrations require a separately approved release");
  const accepted=verifyRemoteMigrationPlan(response,source,"none","before");
  if(accepted.length!==0)fail("unapproved pending migration");
  fs.writeFileSync(statePath,JSON.stringify({source,applied,pending},null,2)+"\n");
  console.log("Verified Production D1 applied prefix; pending migration count: "+pending.length);
}else{
  const state=JSON.parse(fs.readFileSync(statePath,"utf8"));
  if(!Array.isArray(state.source)||!Array.isArray(state.applied)||!Array.isArray(state.pending)||
     JSON.stringify(state.source)!==JSON.stringify(source))fail("migration plan changed during release");
  if(state.pending.length!==0||JSON.stringify(state.applied)!==JSON.stringify(source))
    fail("saved migration plan must contain zero pending migrations");
  verifyRemoteMigrationPlan(response,source,"none","after");
  const applied=readRemoteAppliedMigrations(response);
  if(JSON.stringify(applied)!==JSON.stringify(source))fail("Production D1 did not apply all expected migrations");
  console.log("Verified Production D1 migration ledger: all "+source.length+" migrations applied");
}
