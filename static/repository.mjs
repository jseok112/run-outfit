// A private data repository, never the public app repository.
export const DATA_REPO='jseok112/run-outfit-data';
export const DATA_PATH='runs.json';
const api=`https://api.github.com/repos/${DATA_REPO}`;
const copy=value=>JSON.parse(JSON.stringify(value));
const stamp=run=>run.updated??run.created;
const finite=value=>typeof value==='number'&&Number.isFinite(value);

export function validateRunData(data) {
  if(data?.version!==1||!Array.isArray(data.runs)||data.runs.length>10000)throw new Error('This is not a Run outfit history export.');
  for(const run of data.runs) {
    if(!run||typeof run.id!=='string'||!run.id||run.id.length>128||!finite(run.created)||!finite(stamp(run))||!finite(run.start)||!finite(run.end)||run.end<run.start||!finite(run.duration)||!['easy','workout'].includes(run.effort)
      ||typeof run.location?.name!=='string'||!finite(run.location.latitude)||!finite(run.location.longitude)
      ||typeof run.outfit?.tier?.top!=='string'||typeof run.outfit?.tier?.bottom!=='string'||typeof run.outfit?.tier?.layer!=='string'||!Array.isArray(run.outfit.accessories)||run.outfit.accessories.some(a=>typeof a!=='string')
      ||!finite(run.weather?.avg?.apparent_temperature)||![null,'cold','right','warm'].includes(run.feedback)||typeof run.note!=='string'||typeof run.actualOutfit!=='string'||typeof run.sweat!=='boolean')throw new Error('The run history contains an invalid record.');
    try {new Intl.DateTimeFormat('en-US',{timeZone:run.timezone}).format(new Date(run.start*1000));}catch{throw new Error('A run has an invalid date or timezone.');}
  }
  const deleted=data.deletedRuns??{};
  if(typeof deleted!=='object'||deleted===null||Array.isArray(deleted)||Object.entries(deleted).some(([id,time])=>!id||id.length>128||!finite(time)))throw new Error('Invalid deleted-run history.');
  return {version:1,runs:copy(data.runs),deletedRuns:copy(deleted)};
}

// Per-record timestamps and tombstones preserve edits/deletions across devices,
// offline retries and optimistic GitHub SHA conflicts. Deletes win timestamp ties.
export function mergeRunData(...sources) {
  const runs=new Map(),deleted=Object.create(null);
  for(const source of sources) {
    const data=validateRunData(source);
    for(const [id,time] of Object.entries(data.deletedRuns))deleted[id]=Math.max(deleted[id]??0,time);
    for(const run of data.runs) {
      const previous=runs.get(run.id);
      if(!previous||stamp(run)>stamp(previous)||(stamp(run)===stamp(previous)&&JSON.stringify(run)>JSON.stringify(previous)))runs.set(run.id,run);
    }
  }
  return {version:1,runs:[...runs.values()].filter(run=>stamp(run)>(deleted[run.id]??-1)).sort((a,b)=>b.start-a.start||a.id.localeCompare(b.id)),deletedRuns:Object.fromEntries(Object.entries(deleted).sort(([a],[b])=>a.localeCompare(b)))};
}

export const encodeData=data=>btoa(Array.from(new TextEncoder().encode(JSON.stringify(data,null,2)),byte=>String.fromCharCode(byte)).join(''));
export const decodeData=content=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(content),char=>char.charCodeAt(0))));

export class GitHubRunStore {
  constructor(token,fetcher=globalThis.fetch) {this.token=token;this.fetcher=fetcher.bind(globalThis);}
  async request(path,options={}) {
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
    try {
      return await this.fetcher(`${api}${path}`,{...options,credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,headers:{Accept:'application/vnd.github+json',Authorization:`Bearer ${this.token}`,'X-GitHub-Api-Version':'2022-11-28',...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
    }catch{throw new Error('Could not reach GitHub. Your local runs are safe; try syncing again.');}
    finally{clearTimeout(timeout);}
  }
  check(response) {
    if(!response.ok)throw new Error(`GitHub sync failed (${response.status}). Check your token has Contents read/write for ${DATA_REPO}, or retry later.`);
  }
  async sync(local) {
    local=validateRunData(local);
    const repository=await this.request('');this.check(repository);
    const details=await repository.json();
    if(details.private!==true||details.full_name?.toLowerCase()!==DATA_REPO.toLowerCase())throw new Error('Sync stopped: the run-data repository must remain private.');
    for(let attempt=0;attempt<3;attempt++) {
      const current=await this.request(`/contents/${DATA_PATH}`);
      let remote={version:1,runs:[],deletedRuns:{}},sha;
      if(current.status!==404) {
        this.check(current);const file=await current.json();sha=file.sha;
        if(!sha||file.type!=='file')throw new Error('The GitHub run history is not a regular file.');
        if(file.encoding==='base64')remote=decodeData(file.content);
        else {
          // The Contents API omits inline content above 1 MB. Pin the raw read
          // to the blob we just observed so its data and update SHA agree.
          const raw=await this.request(`/git/blobs/${sha}`,{headers:{Accept:'application/vnd.github.raw+json'}});this.check(raw);remote=await raw.json();
        }
        remote=validateRunData(remote);
      }
      const merged=mergeRunData(remote,local);
      if(sha&&JSON.stringify(merged)===JSON.stringify(mergeRunData(remote)))return merged;
      const response=await this.request(`/contents/${DATA_PATH}`,{method:'PUT',body:JSON.stringify({message:'Update private run history',content:encodeData(merged),...(sha?{sha}:{})})});
      if(response.status===409||response.status===422)continue;
      this.check(response);return merged;
    }
    throw new Error('Another device updated the log. Your local changes are safe; sync again.');
  }
}
