const {app,utilityProcess}=require("electron");
const path=require("node:path");
const fs=require("node:fs");

function backendPath(){
  return app.isPackaged ? path.join(process.resourcesPath,"backend.cjs")
    : path.join(__dirname,"..","build","backend.cjs");
}

function launchBackend(args){
  const modulePath=backendPath();
  if(!fs.existsSync(modulePath))throw new Error("The bundled backend is missing. Reinstall the app or run npm run build:backend.");
  return utilityProcess.fork(modulePath,args,{
    cwd:app.getPath("userData"),stdio:["ignore","pipe","pipe"],serviceName:"Prospecting relay"
  });
}

// Runs the actual bundled runtime and protocol parser against offline synthetic frames.
function backendSelfTest(){
  return new Promise((resolve,reject)=>{
    const child=launchBackend(["--demo"]);
    let stdout="", stderr="", settled=false;
    const finish=(error)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(error){child.kill();reject(error);}else resolve();
    };
    const timer=setTimeout(()=>finish(new Error("Bundled backend self-test timed out; stdout: "+stdout+"; stderr: "+stderr)),15000);
    child.stdout.on("data",chunk=>stdout+=chunk.toString());
    child.stderr.on("data",chunk=>stderr+=chunk.toString());
    child.on("error",(...args)=>finish(new Error("Backend process error: "+args.map(String).join(" "))));
    child.on("exit",code=>{
      try{
        if(code!==0)throw new Error("Backend failed with exit code "+code+": "+stderr);
        const events=stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));
        for(const type of ["reading","position","prospecting-ended"])
          if(!events.some(event=>event.type===type))throw new Error("Missing synthetic event: "+type);
        if(!events.some(event=>event.type==="reading"&&event.target))throw new Error("No estimated target");
        finish();
      }catch(error){finish(error);}
    });
  });
}
module.exports={launchBackend,backendSelfTest};
