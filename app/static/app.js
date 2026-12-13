const upscalePixelLimit = Number(document.body.dataset.upscalePixelLimit);
const upscaleScaleOptions = document.body.dataset.upscaleScales.split(",").map(scale =>
  `<option value="${scale}" ${scale === "4" ? "selected" : ""}>${scale}×</option>`
).join("");
const configs={
  upscale: {
    title: "AI UPSCALE",
    fields: `<div class="field"><label for="model">MODEL</label><select id="model">${document.body.dataset.fastGeneral==="yes"?'<option value="realesr-general-x4v3">Real-ESRGAN · Fast General</option>':""}<option value="realesrgan-x4plus">Real-ESRGAN · General</option><option value="realesrgan-x4plus-anime">Real-ESRGAN · Anime</option><option value="realesr-animevideov3">Real-ESRGAN · Animation</option></select></div>
      <label class="check"><input id="repair-pixelation" type="checkbox" aria-describedby="repair-hint"> Repair pixelation</label>
      <p class="settings-hint" id="repair-hint">Smooths a repeating grid of square blocks. Fine details may still be missing.</p>
      <div class="field" id="photo-repair-field" hidden>
        <label for="photo-repair-style">REPAIR STYLE</label>
        <select id="photo-repair-style" aria-describedby="photo-repair-hint">
          <option value="pixelation">Smooth edges</option>
          <option value="photo-detail">Refine photo detail</option>
        </select>
        <p class="settings-hint" id="photo-repair-hint" hidden>Uses the full General model to bring out subtle texture around smooth edges.</p>
      </div>
      <div class="field">
        <label for="scale">OUTPUT SCALE</label>
        <select id="scale" aria-describedby="upscale-size upscale-method">${upscaleScaleOptions}</select>
      </div>
      <p class="settings-hint" id="upscale-size" aria-live="polite"></p>
      <p class="settings-hint" id="upscale-method" hidden></p>`,
  },
  "remove-background":{title:"BACKGROUND CUTOUT",fields:`<p class="settings-hint">Run automatic U²-Net removal, or select multiple objects with Magic Select. Click each object to keep and background areas to exclude.</p><label class="check"><input id="alpha-matting" type="checkbox"> Refine hair and soft edges <span class="mono">· slower</span></label><div class="field"><label>MAGIC SELECT POINTS</label><div class="magic-modes"><button type="button" class="magic-mode active" data-point-label="1" aria-pressed="true">＋ Keep object</button><button type="button" class="magic-mode" data-point-label="0" aria-pressed="false">− Exclude area</button></div></div><div class="magic-actions"><button type="button" id="magic-undo" disabled>Undo point</button><button type="button" id="magic-clear" disabled>Clear points</button></div><p class="settings-hint" id="magic-count">Click Keep points on every subject you want to retain.</p><button type="button" class="primary magic-run" id="magic-select" disabled>REFINE WITH MAGIC SELECT <span>✦</span></button><div class="field"><label>BASE MODEL</label><div class="readout">U²-NET + SAM MAGIC SELECT</div></div>`},
  split:{title:"IMAGE TILING",fields:`<div class="tile-plan"><canvas id="tile-preview" width="520" height="300" aria-label="Tile layout preview"></canvas><div id="tile-summary" class="tile-summary">Load one image to preview the tile layout.</div></div><div class="inline-fields"><div class="field"><label for="rows">ROWS</label><input id="rows" type="number" min="1" max="12" value="2"></div><div class="field"><label for="columns">COLUMNS</label><input id="columns" type="number" min="1" max="12" value="2"></div></div><div class="field"><label for="tile-overlap">ALIGNMENT OVERLAP · PX</label><input id="tile-overlap" type="number" min="0" max="512" value="0"><small>Repeats edge image area on neighboring pieces to make physical assembly easier.</small></div><p class="settings-hint">ZIP includes numbered PNGs, a source-coordinate manifest, and an assembly note. Maximum 64 tiles.</p>`},
  edit:{title:"IMAGE ADJUSTMENTS",fields:`<div class="edit-toolbar"><div><span class="field-label">START WITH A LOOK</span><div class="edit-presets" role="group" aria-label="Edit presets"><button type="button" class="edit-preset active" data-edit-preset="original">Original</button><button type="button" class="edit-preset" data-edit-preset="bright">Brighten</button><button type="button" class="edit-preset" data-edit-preset="vivid">Vivid</button><button type="button" class="edit-preset" data-edit-preset="mono">B&amp;W</button></div></div><div class="edit-history"><button type="button" id="edit-undo" aria-label="Undo last change" disabled>↶</button><button type="button" id="edit-redo" aria-label="Redo change" disabled>↷</button><button type="button" id="edit-reset">Reset</button></div></div><div class="field"><label for="rotation">ROTATE</label><select id="rotation"><option value="0">Original</option><option value="90">90° clockwise</option><option value="180">180°</option><option value="270">270° clockwise</option></select></div><div class="field"><label for="crop-ratio">CROP RATIO</label><select id="crop-ratio"><option value="free">Original framing</option><option value="1:1">Square · 1:1</option><option value="4:3">Landscape · 4:3</option><option value="3:2">Photo · 3:2</option><option value="16:9">Widescreen · 16:9</option><option value="3:4">Portrait · 3:4</option><option value="2:3">Portrait · 2:3</option></select></div><details class="crop-details"><summary>Fine tune crop · pixels</summary><div class="inline-fields"><div class="field"><label for="crop-x">LEFT · X</label><input id="crop-x" type="number" min="0" value="0"></div><div class="field"><label for="crop-y">TOP · Y</label><input id="crop-y" type="number" min="0" value="0"></div><div class="field"><label for="crop-w">WIDTH</label><input id="crop-w" type="number" min="0" value="0" placeholder="Full"></div><div class="field"><label for="crop-h">HEIGHT</label><input id="crop-h" type="number" min="0" value="0" placeholder="Full"></div></div></details><div class="inline-fields"><div class="field"><label for="width">OUTPUT WIDTH · PX</label><input id="width" type="number" min="0" max="12000" placeholder="Keep size"></div><div class="field"><label for="height">OUTPUT HEIGHT · PX</label><input id="height" type="number" min="0" max="12000" placeholder="Auto"></div></div><div class="field"><label for="brightness">BRIGHTNESS <span id="brightness-value">100%</span></label><input id="brightness" type="range" min="25" max="200" value="100"></div><div class="field"><label for="contrast">CONTRAST <span id="contrast-value">100%</span></label><input id="contrast" type="range" min="25" max="200" value="100"></div><div class="field"><label for="saturation">SATURATION <span id="saturation-value">100%</span></label><input id="saturation" type="range" min="0" max="200" value="100"></div><input id="grayscale" type="checkbox" hidden><p class="edit-dimensions" id="edit-dimensions" aria-live="polite"></p><p class="settings-hint">Adjustments preview instantly and stay reversible until export. Crop presets create a centered crop; use fine-tuning fields to reframe precisely.</p>`},
  "ai-edit":{title:"DEEPSEEK AI EDIT",fields:`<div class="field"><label for="ai-instruction">WHAT SHOULD CHANGE?</label><textarea id="ai-instruction" maxlength="500" rows="3" placeholder="Example: lift the shadows while keeping highlights natural"></textarea><div class="ai-presets" role="group" aria-label="Suggested global edits"><button type="button" class="ai-preset" data-prompt="Lift the shadows while keeping highlights natural">Lift shadows</button><button type="button" class="ai-preset" data-prompt="Improve overall contrast without losing detail in highlights or shadows">Improve contrast</button><button type="button" class="ai-preset" data-prompt="Add a subtle boost to overall color while keeping skin tones natural">Boost color</button><button type="button" class="ai-preset" data-prompt="Add subtle crispness without making edges look harsh">Crisp details</button></div></div><p class="settings-hint">AI Edit makes subtle global tone and detail adjustments to the full image. It cannot target one object, remove or add content, or create extra resolution. Your image preview and instruction are sent to DeepSeek for analysis.</p>`},
  laser:{title:"LASER PREPARATION",fields:`<div class="laser-compare" role="group" aria-label="Compare source and prepared image"><button type="button" class="laser-view active" data-laser-view="prepared" aria-pressed="true">PREPARED</button><button type="button" class="laser-view" data-laser-view="source" aria-pressed="false">SOURCE</button><span id="laser-output-size">Original pixel dimensions</span></div><div class="field"><label for="laser-method">TONAL METHOD</label><select id="laser-method"><option value="threshold">Threshold · sharp black and white</option><option value="dither">Floyd–Steinberg · photo tones</option></select><small>Fast live preview; after export, Prepared shows the exact file.</small></div><div class="field" id="threshold-field"><label for="threshold">THRESHOLD <span id="threshold-value">128</span></label><input id="threshold" type="range" min="0" max="255" value="128"></div><div class="inline-fields"><div class="field"><label for="laser-brightness">BRIGHTNESS <span id="laser-brightness-value">100%</span></label><input id="laser-brightness" type="range" min="50" max="150" value="100"></div><div class="field"><label for="laser-contrast">CONTRAST <span id="laser-contrast-value">100%</span></label><input id="laser-contrast" type="range" min="50" max="180" value="100"></div></div><div class="field"><label for="laser-gamma">GAMMA <span id="laser-gamma-value">1.00</span></label><input id="laser-gamma" type="range" min="50" max="200" value="100"><small>Lower values brighten midtones; higher values darken them.</small></div><div class="field"><label for="laser-transparent">TRANSPARENT AREAS</label><select id="laser-transparent"><option value="white">Treat as white · no engraving</option><option value="black">Treat as black · engrave</option></select></div><label class="check"><input id="invert" type="checkbox"> Invert black and white</label><p class="settings-hint">Exports a 1-bit PNG at the source pixel dimensions. Set laser power, speed, and material settings in your laser software.</p><a id="laser-settings-download" class="laser-settings-download" hidden>Download settings summary</a>`},
};
let active="upscale",selectedFile=null,sourceURL=null,resultURL=null,showingResult=false,sourcePixels=0,sourceDimensions=null,magicPoints=[],magicPointLabel=1,editImage=null,laserImage=null,laserResultSettings=null,laserSettingsURL=null,laserSourceMode=false,laserRenderTimer=null,editUndoStack=[],editRedoStack=[],editLastSnapshot=null,editHistoryTimer=null;
const fileInput=document.querySelector("#file-input"),dropzone=document.querySelector("#dropzone"),preview=document.querySelector("#preview"),magicCanvas=document.querySelector("#magic-canvas"),magicCtx=magicCanvas.getContext("2d"),laserCanvas=document.querySelector("#laser-preview"),editPreview=document.querySelector("#edit-preview"),dropContent=document.querySelector("#drop-content"),button=document.querySelector("#process"),status=document.querySelector("#status"),settings=document.querySelector("#settings-body");
function setStatus(message,kind=""){status.textContent=message;status.className=`status ${kind}`}
function editSnapshot(){return ["rotation","crop-x","crop-y","crop-w","crop-h","width","height","brightness","contrast","saturation","grayscale"].map(id=>id==="grayscale"?String(checked(id)):val(id))}
function syncEditHistory(){const undo=document.querySelector("#edit-undo"),redo=document.querySelector("#edit-redo");if(undo)undo.disabled=!editUndoStack.length;if(redo)redo.disabled=!editRedoStack.length}
function updateEditLabels(){for(const [id,label] of [["brightness","brightness-value"],["contrast","contrast-value"],["saturation","saturation-value"]]){const input=document.querySelector(`#${id}`),output=document.querySelector(`#${label}`);if(input&&output)output.textContent=`${input.value}%`}const output=document.querySelector("#edit-dimensions");if(!output||!editImage)return;let w=Number(val("crop-w",0)),h=Number(val("crop-h",0));w=w>0&&h>0?Math.min(w,editImage.naturalWidth):editImage.naturalWidth;h=h>0&&Number(val("crop-w",0))>0?Math.min(h,editImage.naturalHeight):editImage.naturalHeight;if([90,270].includes(Number(val("rotation",0))))[w,h]=[h,w];const outW=Number(val("width",0)),outH=Number(val("height",0));if(outW){h=outH||Math.max(1,Math.round(h*outW/w));w=outW}else if(outH){w=Math.max(1,Math.round(w*outH/h));h=outH}output.textContent=`Output · ${w.toLocaleString()} × ${h.toLocaleString()} px`}
function drawEditPreview(){if(!editImage||!document.querySelector("#rotation"))return;const W=editImage.naturalWidth,H=editImage.naturalHeight,x=Math.min(W-1,Math.max(0,Number(val("crop-x",0)))),y=Math.min(H-1,Math.max(0,Number(val("crop-y",0)))),cw=Number(val("crop-w",0)),ch=Number(val("crop-h",0)),sw=cw>0&&ch>0?Math.max(1,Math.min(cw,W-x)):W,sh=cw>0&&ch>0?Math.max(1,Math.min(ch,H-y)):H,rotation=Number(val("rotation",0)),turn=rotation===90||rotation===270;const base=document.createElement("canvas");base.width=turn?sh:sw;base.height=turn?sw:sh;const b=base.getContext("2d");if(rotation===90){b.translate(sh,0);b.rotate(Math.PI/2)}else if(rotation===180){b.translate(sw,sh);b.rotate(Math.PI)}else if(rotation===270){b.translate(0,sw);b.rotate(-Math.PI/2)}b.drawImage(editImage,x,y,sw,sh,0,0,sw,sh);let outW=base.width,outH=base.height;const width=Number(val("width",0)),height=Number(val("height",0));if(width){outH=height||Math.max(1,Math.round(outH*width/outW));outW=width}else if(height){outW=Math.max(1,Math.round(outW*height/outH));outH=height}const scale=Math.min(1,960/Math.max(outW,outH)),w=Math.max(1,Math.round(outW*scale)),h=Math.max(1,Math.round(outH*scale));editPreview.width=w;editPreview.height=h;const ctx=editPreview.getContext("2d");ctx.clearRect(0,0,w,h);ctx.filter=`brightness(${Number(val("brightness",100))/100}) contrast(${Number(val("contrast",100))/100}) saturate(${checked("grayscale")?0:Number(val("saturation",100))/100})`;ctx.drawImage(base,0,0,w,h);ctx.filter="none";editPreview.hidden=false;preview.hidden=true;showingResult=true;document.querySelector("#view-toggle").hidden=false;document.querySelector("#view-toggle").textContent="VIEW ORIGINAL";updateEditLabels()}
function applyEditPreset(name){const presets={original:[100,100,100,false],bright:[112,104,100,false],vivid:[100,108,128,false],mono:[100,108,100,true]},p=presets[name];if(!p)return;["brightness","contrast","saturation","grayscale"].forEach((id,i)=>{const el=document.querySelector(`#${id}`);if(id==="grayscale")el.checked=p[i];else el.value=p[i]});document.querySelectorAll(".edit-preset").forEach(item=>item.classList.toggle("active",item.dataset.editPreset===name));drawEditPreview()}
function bindControls(){const brightness=document.querySelector("#brightness"),contrast=document.querySelector("#contrast"),threshold=document.querySelector("#threshold"),method=document.querySelector("#laser-method");brightness?.addEventListener("input",()=>document.querySelector("#brightness-value").textContent=`${brightness.value}%`);contrast?.addEventListener("input",()=>document.querySelector("#contrast-value").textContent=`${contrast.value}%`);threshold?.addEventListener("input",()=>{document.querySelector("#threshold-value").textContent=threshold.value;refreshLaserPreview()});method?.addEventListener("change",()=>{document.querySelector("#threshold-field").classList.toggle("hidden",method.value==="dither");refreshLaserPreview()});["laser-brightness","laser-contrast","laser-gamma","laser-transparent","invert"].forEach(id=>{const control=document.querySelector(`#${id}`);control?.addEventListener("input",()=>{updateLaserLabels();refreshLaserPreview()});control?.addEventListener("change",refreshLaserPreview)});document.querySelectorAll("[data-laser-view]").forEach(item=>item.addEventListener("click",()=>{laserSourceMode=item.dataset.laserView==="source";document.querySelectorAll("[data-laser-view]").forEach(view=>{const activeView=view===item;view.classList.toggle("active",activeView);view.setAttribute("aria-pressed",String(activeView))});renderLaserPreview()}));const redraw=()=>{const canvas=document.querySelector("#tile-preview"),summary=document.querySelector("#tile-summary");if(!canvas||!summary)return;const ctx=canvas.getContext("2d"),rows=Math.max(1,Math.min(12,Number(val("rows",2))||2)),columns=Math.max(1,Math.min(12,Number(val("columns",2))||2)),overlap=Math.max(0,Math.min(512,Number(val("tile-overlap",0))||0));ctx.clearRect(0,0,canvas.width,canvas.height);if(!selectedFile||!preview.complete||!preview.naturalWidth){summary.textContent="Load one image to preview the tile layout.";return}const scale=Math.min((canvas.width-24)/preview.naturalWidth,(canvas.height-24)/preview.naturalHeight),w=preview.naturalWidth*scale,h=preview.naturalHeight*scale,left=(canvas.width-w)/2,top=(canvas.height-h)/2;ctx.drawImage(preview,left,top,w,h);ctx.strokeStyle="#3159e8";ctx.lineWidth=2;for(let c=1;c<columns;c++){const x=left+w*c/columns;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top+h);ctx.stroke()}for(let r=1;r<rows;r++){const y=top+h*r/rows;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(left+w,y);ctx.stroke()}const tileSizes=(length,count)=>Array.from({length:count},(_,i)=>{const start=Math.round(i*length/count),end=Math.round((i+1)*length/count);return{base:end-start,size:end-start+(start>0?overlap:0)+(end<length?overlap:0)}}),widths=tileSizes(preview.naturalWidth,columns),heights=tileSizes(preview.naturalHeight,rows),invalid=rows*columns>64||overlap>512||overlap*2>=Math.min(...widths.map(x=>x.base))||overlap*2>=Math.min(...heights.map(x=>x.base)),describe=sizes=>{const values=[...new Set(sizes.map(x=>x.size))].sort((a,b)=>a-b);return values.length===1?`${values[0]}`:`${values[0]}–${values[values.length-1]}`};summary.textContent=invalid?"Invalid layout · maximum 64 tiles; overlap must be less than half a tile.":`${rows*columns} tiles · ${describe(widths)} × ${describe(heights)} px each, including overlap`;summary.classList.toggle("tile-invalid",invalid)};["rows","columns","tile-overlap"].forEach(id=>document.querySelector(`#${id}`)?.addEventListener("input",redraw));preview.addEventListener("load",redraw,{once:true});redraw();document.querySelectorAll(".ai-preset").forEach(item=>item.addEventListener("click",()=>{const instruction=document.querySelector("#ai-instruction");if(instruction){instruction.value=item.dataset.prompt;instruction.focus()}}));if(active!=="edit")return;editLastSnapshot=editSnapshot();const queueHistory=()=>{clearTimeout(editHistoryTimer);editHistoryTimer=setTimeout(()=>{const next=editSnapshot();if(JSON.stringify(next)!==JSON.stringify(editLastSnapshot)){editUndoStack.push(editLastSnapshot);editRedoStack=[];editLastSnapshot=next;syncEditHistory()}},300)};["rotation","crop-x","crop-y","crop-w","crop-h","width","height","brightness","contrast","saturation","grayscale"].forEach(id=>document.querySelector(`#${id}`)?.addEventListener("input",()=>{document.querySelectorAll(".edit-preset").forEach(item=>item.classList.remove("active"));drawEditPreview();queueHistory()}));document.querySelector("#crop-ratio")?.addEventListener("change",event=>{if(event.target.value==="free"||!editImage)return;const [rw,rh]=event.target.value.split(":").map(Number),ratio=rw/rh;let w=editImage.naturalWidth,h=Math.round(w/ratio);if(h>editImage.naturalHeight){h=editImage.naturalHeight;w=Math.round(h*ratio)}document.querySelector("#crop-x").value=Math.floor((editImage.naturalWidth-w)/2);document.querySelector("#crop-y").value=Math.floor((editImage.naturalHeight-h)/2);document.querySelector("#crop-w").value=w;document.querySelector("#crop-h").value=h;drawEditPreview();queueHistory()});document.querySelectorAll(".edit-preset").forEach(item=>item.addEventListener("click",()=>{editUndoStack.push(editLastSnapshot);editRedoStack=[];applyEditPreset(item.dataset.editPreset);editLastSnapshot=editSnapshot();syncEditHistory()}));document.querySelector("#edit-undo")?.addEventListener("click",()=>{clearTimeout(editHistoryTimer);if(!editUndoStack.length)return;editRedoStack.push(editSnapshot());const s=editUndoStack.pop();["rotation","crop-x","crop-y","crop-w","crop-h","width","height","brightness","contrast","saturation","grayscale"].forEach((id,i)=>{const el=document.querySelector(`#${id}`);if(id==="grayscale")el.checked=s[i]==="true";else el.value=s[i]});editLastSnapshot=editSnapshot();drawEditPreview();syncEditHistory()});document.querySelector("#edit-redo")?.addEventListener("click",()=>{if(!editRedoStack.length)return;editUndoStack.push(editSnapshot());const s=editRedoStack.pop();["rotation","crop-x","crop-y","crop-w","crop-h","width","height","brightness","contrast","saturation","grayscale"].forEach((id,i)=>{const el=document.querySelector(`#${id}`);if(id==="grayscale")el.checked=s[i]==="true";else el.value=s[i]});editLastSnapshot=editSnapshot();drawEditPreview();syncEditHistory()});document.querySelector("#edit-reset")?.addEventListener("click",()=>{["rotation","crop-x","crop-y","crop-w","crop-h","width","height"].forEach((id,i)=>{const el=document.querySelector(`#${id}`);el.value=["0","0","0","0","0","",""][i]});document.querySelector("#brightness").value=100;document.querySelector("#contrast").value=100;document.querySelector("#saturation").value=100;document.querySelector("#grayscale").checked=false;document.querySelector("#crop-ratio").value="free";document.querySelectorAll(".edit-preset").forEach(item=>item.classList.toggle("active",item.dataset.editPreset==="original"));editUndoStack=[];editRedoStack=[];editLastSnapshot=editSnapshot();drawEditPreview();syncEditHistory()});syncEditHistory()}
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

function bindMagicControls(){
  document.querySelectorAll("[data-point-label]").forEach((item)=>item.addEventListener("click",()=>{
    magicPointLabel=Number(item.dataset.pointLabel);
    document.querySelectorAll("[data-point-label]").forEach((mode)=>{const on=mode===item;mode.classList.toggle("active",on);mode.setAttribute("aria-pressed",String(on));});
  }));
  document.querySelector("#magic-undo")?.addEventListener("click",()=>{magicPoints.pop();drawMagicPoints();updateMagicControls();});
  document.querySelector("#magic-clear")?.addEventListener("click",()=>{magicPoints=[];drawMagicPoints();updateMagicControls();});
  document.querySelector("#magic-select")?.addEventListener("click",runMagicSelection);
  updateMagicControls();
}
function updateMagicControls(){
  const keep=magicPoints.filter((point)=>point.label===1).length,exclude=magicPoints.length-keep;
  const count=document.querySelector("#magic-count"),undo=document.querySelector("#magic-undo"),clear=document.querySelector("#magic-clear"),run=document.querySelector("#magic-select");
  if(count)count.textContent=magicPoints.length?`${keep} Keep · ${exclude} Exclude. Add a point to each separate subject or confusing background area.`:"Click Keep points on every subject you want to retain.";
  if(undo)undo.disabled=!magicPoints.length;if(clear)clear.disabled=!magicPoints.length;if(run)run.disabled=!keep||!selectedFile;
}
function drawMagicPoints(){
  if(!magicCanvas.width)return;magicCtx.clearRect(0,0,magicCanvas.width,magicCanvas.height);
  const radius=Math.max(12,magicCanvas.width/65);
  magicPoints.forEach((point)=>{const [x,y]=point.data,keep=point.label===1;magicCtx.beginPath();magicCtx.arc(x,y,radius,0,Math.PI*2);magicCtx.fillStyle=keep?"#1ca66b":"#df514b";magicCtx.fill();magicCtx.strokeStyle="#fff";magicCtx.lineWidth=Math.max(2,radius*.16);magicCtx.stroke();magicCtx.fillStyle="#fff";magicCtx.font=`bold ${radius*1.3}px sans-serif`;magicCtx.textAlign="center";magicCtx.textBaseline="middle";magicCtx.fillText(keep?"+":"−",x,y);});
}
magicCanvas.addEventListener("pointerdown",(event)=>{
  if(active!=="remove-background"||showingResult||!selectedFile)return;
  event.preventDefault();event.stopPropagation();
  if(magicPoints.length>=32){setStatus("Magic Select supports up to 32 points. Clear a few to add more.","error");return;}
  const rect=magicCanvas.getBoundingClientRect(),scale=magicCanvas.width/rect.width;
  magicPoints.push({type:"point",data:[Math.round((event.clientX-rect.left)*scale),Math.round((event.clientY-rect.top)*scale)],label:magicPointLabel});drawMagicPoints();updateMagicControls();
  setStatus(`${magicPointLabel===1?"Keep":"Exclude"} point added. Add points to all subjects and confusing areas.`,"good");
},true);
magicCanvas.addEventListener("click",(event)=>{event.preventDefault();event.stopPropagation();},true);
async function runMagicSelection(){
  if(!selectedFile||!magicPoints.some((point)=>point.label===1))return;
  const button=document.querySelector("#magic-select");button.disabled=true;setStatus("Segmenting the selected subjects…","good");
  const form=new FormData();form.append("file",selectedFile);form.append("operation","magic-select");form.append("sam_prompt_json",JSON.stringify(magicPoints));form.append("alpha_matting",String(checked("alpha-matting")));
  try{const response=await fetch("/api/process",{method:"POST",body:form});if(!response.ok){let message="Magic Select failed.";try{message=(await response.json()).detail||message}catch{}throw new Error(message)}const blob=await response.blob(),disposition=response.headers.get("content-disposition")||"",match=disposition.match(/filename="?([^";]+)"?/i),name=match?.[1]||"magic-cutout.png";const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);if(resultURL)URL.revokeObjectURL(resultURL);resultURL=URL.createObjectURL(blob);preview.src=resultURL;showingResult=true;magicCanvas.hidden=true;editPreview.hidden=true;laserCanvas.hidden=true;document.querySelector("#view-toggle").hidden=false;document.querySelector("#view-toggle").textContent="VIEW ORIGINAL";setStatus("Magic Select complete. Review the transparent PNG and add more points if needed.","good");}catch(error){setStatus(error.message,"error");}finally{updateMagicControls();}
}
function changeTool(name){
  active=name;if(name==="remove-background"&&selectedFile){showingResult=false;preview.src=sourceURL;document.querySelector("#view-toggle").hidden=true}document.querySelectorAll(".tool").forEach((item,index)=>{const on=item.dataset.tool===name;item.classList.toggle("active",on);item.setAttribute("aria-selected",String(on));if(on)document.querySelector("#tool-index").textContent=`0${index+1} / 06`});
  document.querySelector("#tool-title").textContent=configs[name].title;settings.innerHTML=configs[name].fields;editPreview.hidden=true;
  if(name==="edit"&&selectedFile){preview.src=sourceURL;editImage=new Image();editImage.onload=drawEditPreview;editImage.src=sourceURL;editUndoStack=[];editRedoStack=[]}else{preview.hidden=!selectedFile;document.querySelector("#view-toggle").hidden=!resultURL}
  laserCanvas.hidden=name!=="laser";magicCanvas.hidden=!(name==="remove-background"&&selectedFile&&!showingResult);bindControls();bindMagicControls();
  if(name==="laser"){laserSourceMode=false;if(selectedFile)preview.src=showingResult&&resultURL?resultURL:sourceURL;updateLaserLabels();document.querySelector("#threshold-field").classList.toggle("hidden",val("laser-method")==="dither");button.innerHTML='PREPARE LASER PNG <span>↗</span>';renderLaserPreview()}
  else if(name==="edit")button.innerHTML='EXPORT EDIT <span>↗</span>';
  else button.innerHTML='RUN OPERATION <span>↗</span>';
  if(name==="upscale")updateUpscaleOptions();setStatus(selectedFile?"Source ready":"Select a source file to begin");
}
document.querySelectorAll(".tool").forEach(item=>item.addEventListener("click",()=>changeTool(item.dataset.tool)));
function updateUpscaleOptions() {
  const select = document.querySelector("#scale");
  if (!select) return false;

  const requestedScale = Number(select.value);
  for (const option of select.options) {
    const scale = Number(option.value);
    option.disabled = sourcePixels * scale ** 2 > upscalePixelLimit;
    option.textContent = option.disabled ? `${scale}× · over size limit` : `${scale}×`;
  }
  if (select.selectedOptions[0]?.disabled) {
    const bestFit = [...select.options].reverse().find(option => !option.disabled);
    if (bestFit) select.value = bestFit.value;
  }

  const scale = Number(select.value);
  const size = document.querySelector("#upscale-size");
  const limit = `${upscalePixelLimit / 1_000_000} MP limit`;
  if (sourceDimensions) {
    const {width, height} = sourceDimensions;
    const outputWidth = (width * scale).toLocaleString("en-US");
    const outputHeight = (height * scale).toLocaleString("en-US");
    const outputMP = (sourcePixels * scale ** 2 / 1_000_000).toFixed(1);
    size.textContent = `${outputWidth} × ${outputHeight} px · ${outputMP} MP · ${limit}`;
  } else {
    size.textContent = `Load an image to preview the export size · ${limit}`;
  }

  const method = document.querySelector("#upscale-method");
  method.hidden = scale <= 4;
  method.textContent = scale > 4
    ? `One 4× AI restoration pass, followed by resizing to ${scale}×.`
    : "";
  return scale !== requestedScale;
}
function syncPhotoRepair() {
  const style = document.querySelector("#photo-repair-field");
  const generalModel = ["realesr-general-x4v3", "realesrgan-x4plus"].includes(val("model"));
  style.hidden = !checked("repair-pixelation") || !generalModel;
  document.querySelector("#photo-repair-hint").hidden = val("photo-repair-style") !== "photo-detail";
}

settings.addEventListener("change", event => {
  if (event.target.id === "scale") updateUpscaleOptions();
  if (["model", "repair-pixelation", "photo-repair-style"].includes(event.target.id)) syncPhotoRepair();
});
function loadFile(file){
  if(!file)return;if(!file.type.startsWith("image/")){setStatus("Choose a supported image file.","error");return}
  if(sourceURL)URL.revokeObjectURL(sourceURL);if(resultURL)URL.revokeObjectURL(resultURL);if(laserSettingsURL)URL.revokeObjectURL(laserSettingsURL);
  sourceURL=URL.createObjectURL(file);resultURL=null;laserSettingsURL=null;laserResultSettings=null;showingResult=false;clearTimeout(editHistoryTimer);editUndoStack=[];editRedoStack=[];magicPoints=[];sourcePixels=0;sourceDimensions=null;selectedFile=file;editImage=null;updateUpscaleOptions();
  if(active==="edit"){editImage=new Image();editImage.onload=drawEditPreview;editImage.src=sourceURL}
  laserImage=new Image();laserImage.onload=()=>{if(selectedFile===file&&active==="laser")renderLaserPreview()};laserImage.src=sourceURL;
  preview.src=sourceURL;preview.hidden=active==="laser";laserCanvas.hidden=active!=="laser";editPreview.hidden=true;dropContent.hidden=true;
  const meta=document.querySelector("#image-meta");meta.textContent=`${file.name} · ${(file.size/1024/1024).toFixed(1)} MB`;meta.hidden=false;document.querySelector("#view-toggle").hidden=true;
  const oldLink=document.querySelector("#laser-settings-download");if(oldLink)oldLink.hidden=true;
  button.disabled=true;setStatus("Reading image dimensions…");const dimensions=new Image();dimensions.onload=()=>{if(selectedFile!==file)return;sourceDimensions={width:dimensions.naturalWidth,height:dimensions.naturalHeight};sourcePixels=sourceDimensions.width*sourceDimensions.height;magicCanvas.width=dimensions.naturalWidth;magicCanvas.height=dimensions.naturalHeight;magicCanvas.hidden=active!=="remove-background";drawMagicPoints();updateMagicControls();if(sourcePixels>12_000_000){setStatus(`This image is ${(sourcePixels/1_000_000).toFixed(1)} MP. The limit is 12 MP.`,"error");return}const scaleAdjusted=updateUpscaleOptions();button.disabled=false;const scaleLabel=active==="upscale"?` · ${val("scale","4")}× selected${scaleAdjusted ? " (within size limit)" : ""}`:"";setStatus(`Image loaded · ${dimensions.naturalWidth} × ${dimensions.naturalHeight}${scaleLabel}`,"good");if(active==="laser")renderLaserPreview()};dimensions.onerror=()=>{if(selectedFile===file)setStatus("The image preview could not be loaded.","error")};dimensions.src=sourceURL;
}
fileInput.addEventListener("change",()=>loadFile(fileInput.files[0]));for(const ev of ["dragenter","dragover"]){dropzone.addEventListener(ev,e=>{e.preventDefault();dropzone.classList.add("drag")})}for(const ev of ["dragleave","drop"]){dropzone.addEventListener(ev,e=>{e.preventDefault();dropzone.classList.remove("drag")})}dropzone.addEventListener("drop",e=>loadFile(e.dataTransfer.files[0]));
function val(id,fallback=""){const el=document.getElementById(id);return el?el.value:fallback}function checked(id){return Boolean(document.getElementById(id)?.checked)}
const progressIndicator=document.querySelector("#progress-indicator"),progressMessage=document.querySelector("#progress-message"),progressTime=document.querySelector("#progress-time");
const upscaleOrigin = document.body.dataset.upscaleOrigin || "";
function startProgress(started) {
  progressIndicator.hidden = false;
  progressMessage.textContent = "Waiting for the result…";
  progressIndicator.setAttribute("aria-valuetext", progressMessage.textContent);
  progressTime.textContent = "00:00";
  setStatus("");
  const timer = window.setInterval(() => {
    const elapsed = Math.floor((performance.now() - started) / 1000);
    const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const seconds = String(elapsed % 60).padStart(2, "0");
    progressTime.textContent = `${minutes}:${seconds}`;
  }, 250);
  return () => {
    window.clearInterval(timer);
    progressIndicator.hidden = true;
  };
}
button.addEventListener("click",async()=>{
  const started = performance.now();
  if(!selectedFile)return;if(active==="split"){const rows=Number(val("rows","2")),columns=Number(val("columns","2")),overlap=Number(val("tile-overlap","0"));if(!Number.isInteger(rows)||!Number.isInteger(columns)||rows<1||columns<1||rows>12||columns>12||rows*columns>64||!Number.isInteger(overlap)||overlap<0||overlap>512||overlap*2>=preview.naturalWidth/columns||overlap*2>=preview.naturalHeight/rows){setStatus("Choose up to 64 tiles and an overlap smaller than half a tile edge.","error");return}}
  const form=new FormData();form.append("file",selectedFile);form.append("operation",active);
  if(active==="ai-edit"){form.append("instruction",val("ai-instruction"));if(!val("ai-instruction").trim()){setStatus("Describe the change you want first.","error");return}}
  const values={model:val("model","realesrgan-x4plus"),scale:val("scale","4"),rows:val("rows","2"),columns:val("columns","2"),tile_overlap:val("tile-overlap","0"),rotation:val("rotation","0"),width:val("width","0")||"0",height:val("height","0")||"0",brightness:String(Number(val("brightness","100"))/100),contrast:String(Number(val("contrast","100"))/100),saturation:String(Number(val("saturation","100"))/100),grayscale:String(checked("grayscale")),crop_x:val("crop-x","0"),crop_y:val("crop-y","0"),crop_width:val("crop-w","0"),crop_height:val("crop-h","0"),threshold:val("threshold","128"),laser_method:val("laser-method","threshold"),invert:String(checked("invert")),laser_brightness:String(Number(val("laser-brightness","100"))/100),laser_contrast:String(Number(val("laser-contrast","100"))/100),laser_gamma:String(Number(val("laser-gamma","100"))/100),laser_transparent:val("laser-transparent","white"),alpha_matting:String(checked("alpha-matting"))};
  for(const [key,value]of Object.entries(values))form.append(key,value);
  if (active === "upscale" && checked("repair-pixelation")) {
    const photoStyle = document.querySelector("#photo-repair-field");
    form.append("restoration", photoStyle.hidden ? "pixelation" : val("photo-repair-style"));
  }
  button.disabled=true;button.classList.add("busy");button.innerHTML='<span class="button-spinner" aria-hidden="true"></span> PROCESSING';
  const stopProgress=startProgress(started);
  try{
    const endpoint = active === "upscale" ? upscaleOrigin + "/api/process"
      : active === "ai-edit" ? "/api/ai-edit" : "/api/process";
    const response = await fetch(endpoint, {method:"POST", body:form});
    if(!response.ok){let message="Image processing failed.";try{message=(await response.json()).detail||message}catch{}throw new Error(message)}
    progressMessage.textContent="Preparing your download…";progressIndicator.setAttribute("aria-valuetext","Preparing your download");
    const summary=response.headers.get("X-EtchLab-AI-Summary"),blob=await response.blob(),disposition=response.headers.get("content-disposition")||"",match=disposition.match(/filename="?([^";]+)"?/i),name=match?.[1]||"etchlab-export";
    const elapsed = ((performance.now() - started) / 1000).toFixed(2);
    const repair = response.headers.get("X-EtchLab-Restoration");
    const repairStatus = {
      applied: " · Pixelation repaired",
      "photo-detail": " · Photo detail applied",
      "no-grid": " · No regular pixel grid found",
    };
    const upscaleStatus = `PNG ready in ${elapsed} s · ${values.scale}×` + (repairStatus[repair] ?? "");
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    if(blob.type.startsWith("image/")){
      if(resultURL)URL.revokeObjectURL(resultURL);resultURL=URL.createObjectURL(blob);showingResult=true;
      if(active==="laser"){laserResultSettings=laserSettingsKey(values);createLaserSettingsDownload(selectedFile,values);renderLaserPreview();setStatus(`Prepared ${laserImage.naturalWidth} × ${laserImage.naturalHeight} px 1-bit PNG · ${name}`,"good")}
      else{laserResultSettings=null;preview.src=resultURL;preview.hidden=false;editPreview.hidden=true;laserCanvas.hidden=true;magicCanvas.hidden=true;editPreview.hidden=true;laserCanvas.hidden=true;document.querySelector("#view-toggle").hidden=false;document.querySelector("#view-toggle").textContent="VIEW ORIGINAL";setStatus(active==="upscale"?upscaleStatus:summary?`AI applied: ${decodeURIComponent(summary)}`:`Result preview · ${name}`,"good")}
    }else{if(resultURL)URL.revokeObjectURL(resultURL);resultURL=null;showingResult=false;preview.src=sourceURL;preview.hidden=false;editPreview.hidden=true;laserCanvas.hidden=true;document.querySelector("#view-toggle").hidden=true;setStatus(`Download ready · ${name}`,"good")}
  }catch(error){setStatus(error.message,"error")}
  finally{stopProgress();button.disabled=false;button.classList.remove("busy");button.innerHTML=active==='laser'?'PREPARE LASER PNG <span>↗</span>':active==='edit'?'EXPORT EDIT <span>↗</span>':'RUN OPERATION <span>↗</span>'}
});
document.querySelector("#view-toggle").addEventListener("click",event=>{event.preventDefault();event.stopPropagation();if(active==="laser")return;if(active==="edit"&&editImage){showingResult=!showingResult;editPreview.hidden=!showingResult;preview.hidden=showingResult;if(!showingResult)preview.src=sourceURL;document.querySelector("#view-toggle").textContent=showingResult?"VIEW ORIGINAL":"VIEW EDIT";return}if(!sourceURL||!resultURL)return;showingResult=!showingResult;preview.src=showingResult?resultURL:sourceURL;magicCanvas.hidden=!(active==="remove-background"&&!showingResult);if(!magicCanvas.hidden)drawMagicPoints();document.querySelector("#view-toggle").textContent=showingResult?"VIEW ORIGINAL":"VIEW RESULT"});
changeTool("upscale");
// Warm the GPU while the visitor chooses a file on the CPU-hosted site.
if (upscaleOrigin) fetch(upscaleOrigin + "/healthz", {cache:"no-store"}).catch(() => {});
