import {createIndex,type SearchIndex,type WorkerRequest,type WorkerReply} from './quick-search';

let index:SearchIndex;
self.onmessage=({data}:MessageEvent<WorkerRequest>)=>{
 if('library' in data)index=createIndex(data.library);
 else if('extra' in data)index.update(data.extra);
 else self.postMessage({id:data.id,hits:index.search(data.request)} satisfies WorkerReply);
};
