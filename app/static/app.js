const configs={
  upscale:{title:"AI UPSCALE",fields:`<div class="field"><label for="model">MODEL</label><select id="model"><option value="realesrgan-x4plus">Real-ESRGAN · General</option><option value="realesrgan-x4plus-anime">Real-ESRGAN · Anime</option><option value="realesr-animevideov3">Real-ESRGAN · Animation</option></select></div><div class="field"><label for="scale">SCALE</label><select id="scale"><option value="2">2× · balanced detail</option><option value="3">3× · larger output</option><option value="4" selected>4× · maximum detail</option></select></div><p class="settings-hint">AI restoration can add texture. Review the output before engraving.</p>`},
  "remove-background":{title:"BACKGROUND CUTOUT",fields:`<p class="settings-hint">Separate the foreground with the lightweight U²-Net-P model. Output is a transparent PNG. Fine edges may need a second pass in your laser software.</p><div class="field"><label>PROCESSING</label><div class="readout">U²-NET-P · CPU INFERENCE</div></div>`},
  split:{title:"IMAGE TILING",fields:`<div class="inline-fields"><div class="field"><label for="rows">ROWS</label><input id="rows" type="number" min="1" max="12" value="2"></div><div class="field"><label for="columns">COLUMNS</label><input id="columns" type="number" min="1" max="12" value="2"></div></div><p class="settings-hint">Pieces are divided evenly and exported together as a numbered ZIP. Up to 64 tiles.</p>`},
  edit:{title:"IMAGE ADJUSTMENTS",fields:`<div class="field"><label>ROTATION</label><select id="rotation"><option value="0">No rotation</option><option value="90">90° clockwise</option><option value="180">180°</option><option value="270">270° clockwise</option></select></div><details class="crop-details"><summary>Crop rectangle · pixels</summary><div class="inline-fields"><div class="field"><label for="crop-x">LEFT · X</label><input id="crop-x" type="number" min="0" value="0"></div><div class="field"><label for="crop-y">TOP · Y</label><input id="crop-y" type="number" min="0" value="0"></div><div class="field"><label for="crop-w">WIDTH</label><input id="crop-w" type="number" min="0" value="0" placeholder="Full"></div><div class="field"><label for="crop-h">HEIGHT</label><input id="crop-h" type="number" min="0" value="0" placeholder="Full"></div></div></details><div class="inline-fields"><div class="field"><label for="width">WIDTH · PX</label><input id="width" type="number" min="0" max="12000" placeholder="Original"></div><div class="field"><label for="height">HEIGHT · PX</label><input id="height" type="number" min="0" max="12000" placeholder="Auto"></div></div><div class="field"><label for="brightness">BRIGHTNESS <span id="brightness-value">100%</span></label><input id="brightness" type="range" min="25" max="200" value="100"></div><div class="field"><label for="contrast">CONTRAST <span id="contrast-value">100%</span></label><input id="contrast" type="range" min="25" max="200" value="100"></div><label class="check"><input id="grayscale" type="checkbox"> Convert to grayscale</label><p class="settings-hint">Crop coordinates begin at the image's top-left corner. Leave crop width and height at zero for the full image.</p>`},
  "ai-edit":{title:"DEEPSEEK AI EDIT",fields:`<div class="field"><label for="ai-instruction">WHAT SHOULD CHANGE?</label><textarea id="ai-instruction" maxlength="500" rows="3" placeholder="Example: brighten the subject and bring out detail in the dark areas"></textarea></div><p class="settings-hint">DeepSeek analyzes a reduced copy, then EtchLab applies safe brightness, contrast, color, and sharpness adjustments to the full-size image. It cannot remove objects or create extra resolution. The image is sent to DeepSeek for analysis.</p>`},
  laser:{title:"LASER PREPARATION",fields:`<div class="laser-compare" role="group" aria-label="Compare source and prepared image"><button type="button" class="laser-view active" data-laser-view="prepared" aria-pressed="true">PREPARED</button><button type="button" class="laser-view" data-laser-view="source" aria-pressed="false">SOURCE</button><span id="laser-output-size">Original pixel dimensions</span></div><div class="field"><label for="laser-method">TONAL METHOD</label><select id="laser-method"><option value="threshold">Threshold · sharp black and white</option><option value="dither">Floyd–Steinberg · photo tones</option></select><small>Fast live preview; after export, Prepared shows the exact file.</small></div><div class="field" id="threshold-field"><label for="threshold">THRESHOLD <span id="threshold-value">128</span></label><input id="threshold" type="range" min="0" max="255" value="128"></div><div class="inline-fields"><div class="field"><label for="laser-brightness">BRIGHTNESS <span id="laser-brightness-value">100%</span></label><input id="laser-brightness" type="range" min="50" max="150" value="100"></div><div class="field"><label for="laser-contrast">CONTRAST <span id="laser-contrast-value">100%</span></label><input id="laser-contrast" type="range" min="50" max="180" value="100"></div></div><div class="field"><label for="laser-gamma">GAMMA <span id="laser-gamma-value">1.00</span></label><input id="laser-gamma" type="range" min="50" max="200" value="100"><small>Lower values brighten midtones; higher values darken them.</small></div><div class="field"><label for="laser-transparent">TRANSPARENT AREAS</label><select id="laser-transparent"><option value="white">Treat as white · no engraving</option><option value="black">Treat as black · engrave</option></select></div><label class="check"><input id="invert" type="checkbox"> Invert black and white</label><p class="settings-hint">Exports a 1-bit PNG at the source pixel dimensions. Set laser power, speed, and material settings in your laser software.</p><a id="laser-settings-download" class="laser-settings-download" hidden>Download settings summary</a>`},
};
let active="upscale",selectedFile=null,sourceURL=null,resultURL=null,showingResult=false,sourcePixels=0;
let laserImage=null,laserResultSettings=null,laserSettingsURL=null,laserSourceMode=false,laserRenderTimer=null;
const fileInput=document.querySelector("#file-input"),dropzone=document.querySelector("#dropzone"),preview=document.querySelector("#preview"),laserCanvas=document.querySelector("#laser-preview"),dropContent=document.querySelector("#drop-content"),button=document.querySelector("#process"),status=document.querySelector("#status"),settings=document.querySelector("#settings-body");
function setStatus(message,kind=""){status.textContent=message;status.className=`status ${kind}`}
function bindControls(){
  const brightness=document.querySelector("#brightness"),contrast=document.querySelector("#contrast"),threshold=document.querySelector("#threshold"),method=document.querySelector("#laser-method");
  brightness?.addEventListener("input",()=>document.querySelector("#brightness-value").textContent=`${brightness.value}%`);
  contrast?.addEventListener("input",()=>document.querySelector("#contrast-value").textContent=`${contrast.value}%`);
  threshold?.addEventListener("input",()=>{document.querySelector("#threshold-value").textContent=threshold.value;refreshLaserPreview()});
  method?.addEventListener("change",()=>{document.querySelector("#threshold-field").classList.toggle("hidden",method.value==="dither");refreshLaserPreview()});
  ["laser-brightness","laser-contrast","laser-gamma","laser-transparent","invert"].forEach(id=>{
    const control=document.querySelector(`#${id}`);
    control?.addEventListener("input",()=>{updateLaserLabels();refreshLaserPreview()});
    control?.addEventListener("change",refreshLaserPreview);
  });
  document.querySelectorAll("[data-laser-view]").forEach(item=>item.addEventListener("click",()=>{
    laserSourceMode=item.dataset.laserView==="source";
    document.querySelectorAll("[data-laser-view]").forEach(view=>{const activeView=view===item;view.classList.toggle("active",activeView);view.setAttribute("aria-pressed",String(activeView))});
    renderLaserPreview();
  }));
}
function updateLaserLabels(){
  for(const [input,label,format] of [["laser-brightness","laser-brightness-value",v=>`${v}%`],["laser-contrast","laser-contrast-value",v=>`${v}%`],["laser-gamma","laser-gamma-value",v=>(Number(v)/100).toFixed(2)]]){
    const control=document.querySelector(`#${input}`),text=document.querySelector(`#${label}`);if(control&&text)text.textContent=format(control.value);
  }
}
function laserValues(){return {laser_method:val("laser-method","threshold"),threshold:val("threshold","128"),laser_brightness:String(Number(val("laser-brightness","100"))/100),laser_contrast:String(Number(val("laser-contrast","100"))/100),laser_gamma:String(Number(val("laser-gamma","100"))/100),laser_transparent:val("laser-transparent","white"),invert:String(checked("invert"))}}
function laserSettingsKey(values){return JSON.stringify([values.laser_method,values.threshold,values.laser_brightness,values.laser_contrast,values.laser_gamma,values.laser_transparent,values.invert])}
function refreshLaserPreview(){window.clearTimeout(laserRenderTimer);laserSourceMode=false;const summary=document.querySelector("#laser-settings-download");if(summary)summary.hidden=true;document.querySelectorAll("[data-laser-view]").forEach(view=>{const selected=view.dataset.laserView==="prepared";view.classList.toggle("active",selected);view.setAttribute("aria-pressed",String(selected))});if(active==="laser")setStatus("Preview updated · prepare to export these settings.");laserRenderTimer=window.setTimeout(renderLaserPreview,45)}
function renderLaserPreview(){
  if(active!=="laser"||!selectedFile)return;
  if(laserSourceMode){preview.src=sourceURL;preview.hidden=false;laserCanvas.hidden=true;return}
  const values=laserValues();
  if(resultURL&&laserResultSettings===laserSettingsKey(values)){preview.src=resultURL;preview.hidden=false;laserCanvas.hidden=true;return}
  if(!laserImage?.complete||!laserImage.naturalWidth)return;
  const scale=Math.min(1,1100/Math.max(laserImage.naturalWidth,laserImage.naturalHeight)),width=Math.max(1,Math.round(laserImage.naturalWidth*scale)),height=Math.max(1,Math.round(laserImage.naturalHeight*scale));
  laserCanvas.width=width;laserCanvas.height=height;
  const ctx=laserCanvas.getContext("2d",{willReadFrequently:true}),background=values.laser_transparent==="black"?"#000":"#fff";
  ctx.fillStyle=background;ctx.fillRect(0,0,width,height);ctx.drawImage(laserImage,0,0,width,height);
  const frame=ctx.getImageData(0,0,width,height),data=frame.data,levels=new Float32Array(width*height),brightness=Number(values.laser_brightness),contrast=Number(values.laser_contrast),gamma=Number(values.laser_gamma),cutoff=values.laser_method==="dither"?128:Number(values.threshold),invert=values.invert==="true";
  for(let pixel=0,i=0;i<data.length;pixel++,i+=4){const gray=(data[i]*.299+data[i+1]*.587+data[i+2]*.114)*brightness,leveled=Math.max(0,Math.min(255,(gray-128)*contrast+128));levels[pixel]=255*Math.pow(leveled/255,gamma)}
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const index=y*width+x,old=levels[index],quantized=old>=cutoff?255:0,out=invert?255-quantized:quantized,offset=index*4;
    data[offset]=data[offset+1]=data[offset+2]=out;data[offset+3]=255;
    if(values.laser_method!=="dither")continue;
    const error=old-quantized;if(x+1<width)levels[index+1]+=error*7/16;
    if(y+1<height){if(x>0)levels[index+width-1]+=error*3/16;levels[index+width]+=error*5/16;if(x+1<width)levels[index+width+1]+=error/16}
  }
  ctx.putImageData(frame,0,0);laserCanvas.hidden=false;preview.hidden=true;document.querySelector("#view-toggle").hidden=true;
  const size=document.querySelector("#laser-output-size");if(size)size.textContent=`${laserImage.naturalWidth.toLocaleString()} × ${laserImage.naturalHeight.toLocaleString()} px · 1-bit PNG`;
}
function createLaserSettingsDownload(file,values){
  if(laserSettingsURL)URL.revokeObjectURL(laserSettingsURL);
  const lines=["Laser Prep settings",`Source: ${laserImage.naturalWidth} x ${laserImage.naturalHeight} px`,`Output: ${laserImage.naturalWidth} x ${laserImage.naturalHeight} px, 1-bit PNG`,`Method: ${values.laser_method==="dither"?"Floyd-Steinberg dithering":`Threshold (${values.threshold})`}`,`Brightness: ${Math.round(Number(values.laser_brightness)*100)}%`,`Contrast: ${Math.round(Number(values.laser_contrast)*100)}%`,`Gamma: ${Number(values.laser_gamma).toFixed(2)}`,`Transparent areas: ${values.laser_transparent}`,`Inverted: ${values.invert==="true"?"yes":"no"}`,"Set power, speed, and material settings in the laser software."].join("\n");
  laserSettingsURL=URL.createObjectURL(new Blob([lines],{type:"text/plain;charset=utf-8"}));
  const link=document.querySelector("#laser-settings-download");link.href=laserSettingsURL;link.download=`${file.name.replace(/\.[^.]+$/,"")}_laser_settings.txt`;link.hidden=false;
}
function changeTool(name){
  active=name;document.querySelectorAll(".tool").forEach((item,index)=>{const on=item.dataset.tool===name;item.classList.toggle("active",on);item.setAttribute("aria-selected",String(on));if(on)document.querySelector("#tool-index").textContent=`0${index+1} / 06`});
  document.querySelector("#tool-title").textContent=configs[name].title;settings.innerHTML=configs[name].fields;bindControls();
  laserCanvas.hidden=name!=="laser";preview.hidden=name==="laser"||!selectedFile;
  if(name==="laser"){
    laserSourceMode=false;preview.src=showingResult&&resultURL?resultURL:sourceURL;updateLaserLabels();
    document.querySelector("#threshold-field").classList.toggle("hidden",val("laser-method")==="dither");
    button.innerHTML='PREPARE LASER PNG <span>↗</span>';renderLaserPreview();
  }else{
    if(selectedFile){preview.src=showingResult&&resultURL?resultURL:sourceURL;preview.hidden=false}
    button.innerHTML='PROCESS IMAGE <span>↗</span>';
  }
  if(name==="upscale")selectSafeUpscale();
  setStatus(selectedFile?"Source ready":"Select an image to begin");
}
document.querySelectorAll(".tool").forEach(item=>item.addEventListener("click",()=>changeTool(item.dataset.tool)));
function selectSafeUpscale(){const scaleSelect=document.querySelector("#scale");if(!scaleSelect||!sourcePixels)return;const safeScale=[4,3,2].find(scale=>sourcePixels*scale*scale<=48_000_000);if(safeScale)scaleSelect.value=String(safeScale)}
function loadFile(file){
  if(!file)return;if(!file.type.startsWith("image/")){setStatus("Choose a supported image file.","error");return}
  if(sourceURL)URL.revokeObjectURL(sourceURL);if(resultURL)URL.revokeObjectURL(resultURL);if(laserSettingsURL)URL.revokeObjectURL(laserSettingsURL);
  sourceURL=URL.createObjectURL(file);resultURL=null;laserSettingsURL=null;laserResultSettings=null;showingResult=false;sourcePixels=0;selectedFile=file;
  laserImage=new Image();laserImage.onload=()=>{if(selectedFile===file&&active==="laser")renderLaserPreview()};laserImage.src=sourceURL;
  preview.src=sourceURL;preview.hidden=active==="laser";laserCanvas.hidden=active!=="laser";dropContent.hidden=true;
  const meta=document.querySelector("#image-meta");meta.textContent=`${file.name} · ${(file.size/1024/1024).toFixed(1)} MB`;meta.hidden=false;document.querySelector("#view-toggle").hidden=true;
  const oldLink=document.querySelector("#laser-settings-download");if(oldLink)oldLink.hidden=true;
  button.disabled=true;setStatus("Reading image dimensions…");const dimensions=new Image();dimensions.onload=()=>{if(selectedFile!==file)return;sourcePixels=dimensions.naturalWidth*dimensions.naturalHeight;if(sourcePixels>12_000_000){setStatus(`This image is ${(sourcePixels/1_000_000).toFixed(1)} MP. The limit is 12 MP.`,"error");return}selectSafeUpscale();button.disabled=false;setStatus(`Image loaded · ${dimensions.naturalWidth} × ${dimensions.naturalHeight}`,"good");if(active==="laser")renderLaserPreview()};dimensions.onerror=()=>{if(selectedFile===file)setStatus("The image preview could not be loaded.","error")};dimensions.src=sourceURL;
}
fileInput.addEventListener("change",()=>loadFile(fileInput.files[0]));for(const ev of ["dragenter","dragover"]){dropzone.addEventListener(ev,e=>{e.preventDefault();dropzone.classList.add("drag")})}for(const ev of ["dragleave","drop"]){dropzone.addEventListener(ev,e=>{e.preventDefault();dropzone.classList.remove("drag")})}dropzone.addEventListener("drop",e=>loadFile(e.dataTransfer.files[0]));
function val(id,fallback=""){const el=document.getElementById(id);return el?el.value:fallback}function checked(id){return Boolean(document.getElementById(id)?.checked)}
button.addEventListener("click",async()=>{
  if(!selectedFile)return;
  if(active==="ai-edit"){if(!val("ai-instruction").trim()){setStatus("Describe the change you want first.","error");return}}
  const values={model:val("model","realesrgan-x4plus"),scale:val("scale","4"),rows:val("rows","2"),columns:val("columns","2"),rotation:val("rotation","0"),width:val("width","0")||"0",height:val("height","0")||"0",brightness:String(Number(val("brightness","100"))/100),contrast:String(Number(val("contrast","100"))/100),grayscale:String(checked("grayscale")),crop_x:val("crop-x","0"),crop_y:val("crop-y","0"),crop_width:val("crop-w","0"),crop_height:val("crop-h","0"),threshold:val("threshold","128"),laser_method:val("laser-method","threshold"),invert:String(checked("invert")),laser_brightness:String(Number(val("laser-brightness","100"))/100),laser_contrast:String(Number(val("laser-contrast","100"))/100),laser_gamma:String(Number(val("laser-gamma","100"))/100),laser_transparent:val("laser-transparent","white")};
  const form=new FormData();form.append("file",selectedFile);form.append("operation",active);if(active==="ai-edit")form.append("instruction",val("ai-instruction"));for(const [key,value]of Object.entries(values))form.append(key,value);
  button.disabled=true;button.classList.add("busy");button.firstChild.textContent="PROCESSING ";setStatus(active==="upscale"?"Upscaling may take a few minutes for large images…":active==="ai-edit"?"Sending a reduced preview to DeepSeek for analysis…":"Processing image…");
  try{
    const endpoint=active==="ai-edit"?"/api/ai-edit":"/api/process",response=await fetch(endpoint,{method:"POST",body:form});
    if(!response.ok){let message="Image processing failed.";try{message=(await response.json()).detail||message}catch{}throw new Error(message)}
    const summary=response.headers.get("X-EtchLab-AI-Summary"),blob=await response.blob(),disposition=response.headers.get("content-disposition")||"",match=disposition.match(/filename="?([^";]+)"?/i),name=match?.[1]||"image-export",url=URL.createObjectURL(blob),download=document.createElement("a");download.href=url;download.download=name;download.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    if(blob.type.startsWith("image/")){
      if(resultURL)URL.revokeObjectURL(resultURL);resultURL=URL.createObjectURL(blob);showingResult=true;
      if(active==="laser"){laserResultSettings=laserSettingsKey(values);createLaserSettingsDownload(selectedFile,values);renderLaserPreview();setStatus(`Prepared ${laserImage.naturalWidth} × ${laserImage.naturalHeight} px 1-bit PNG · ${name}`,"good")}
      else{laserResultSettings=null;preview.src=resultURL;preview.hidden=false;laserCanvas.hidden=true;document.querySelector("#view-toggle").hidden=false;document.querySelector("#view-toggle").textContent="VIEW ORIGINAL";setStatus(summary?`AI applied: ${decodeURIComponent(summary)}`:`Result preview · ${name}`,"good")}
    }else{if(resultURL)URL.revokeObjectURL(resultURL);resultURL=null;showingResult=false;preview.src=sourceURL;document.querySelector("#view-toggle").hidden=true;setStatus(`Download ready · ${name}`,"good")}
  }catch(error){setStatus(error.message,"error")}
  finally{button.disabled=false;button.classList.remove("busy");button.innerHTML=active==="laser"?'PREPARE LASER PNG <span>↗</span>':'PROCESS IMAGE <span>↗</span>'}
});
document.querySelector("#view-toggle").addEventListener("click",()=>{if(!sourceURL||!resultURL||active==="laser")return;showingResult=!showingResult;preview.src=showingResult?resultURL:sourceURL;document.querySelector("#view-toggle").textContent=showingResult?"VIEW ORIGINAL":"VIEW RESULT"});
bindControls();
