// Both projections use the booked grid. The depth and separation in 3D are illustrative.
const angle3D = [.83, -.27, .56, .4];
const depth3D = 10;

function plane(job, tiles, spatial) {
  const {width, height} = job.sheet;
  const [a, b, c, d] = spatial ? angle3D : [1, 0, 0, 1];
  const scale = Math.min(620 / (a * width + c * height), 266 / (-b * width + d * height));
  const point = (x, y, z = 0) => {
    const u = (x - width / 2) * scale, v = (y - height / 2) * scale;
    return [+(365 + a*u + c*v).toFixed(2), +(186 + b*u + d*v - z).toFixed(2)];
  };
  const depth = spatial ? depth3D : 0;
  const outline = (x, y, w, h, z) =>
    `M${point(x,y,z)}L${point(x+w,y,z)} ${point(x+w,y+h,z)} ${point(x,y+h,z)}Z`;

  function dimension(start, end, length, offset) {
    const angle = Math.atan2(end[1]-start[1], end[0]-start[0]) * 180 / Math.PI;
    const span = Math.hypot(end[1]-start[1], end[0]-start[0]);
    if (span < 66) return "";
    return `<g transform="translate(${start}) rotate(${angle}) translate(0 ${offset})">
      <path class="rule" pathLength="1" d="M0 -5v10M0 0H${span}m0 -5v10"/>
      <text class="dim" x="${span/2}" y="${offset > 0 ? 18 : -7}">${length} mm</text></g>`;
  }

  function tile({x, y, width:w, height:h, name, type}) {
    const gap = spatial ? Math.min(4.5 / scale, w * .05, h * .05) : 0;
    const left = x + gap, right = x + w - gap, top = y + gap, bottom = y + h - gap;
    const centre = point(x+w/2, y+h/2, depth);
    const show = w*scale > 26 && h*scale > (spatial ? 48 : 23);
    const showSize = w*scale > 108 && h*scale > (spatial ? 95 : 55);
    return `<g class="tile ${type}-tile">
      <title>${type === "part" ? "Part" : "Offcut"} ${name} · ${w} × ${h} mm</title>
      ${spatial ? `<path class="edge" d="M${point(left,top,depth)}L${point(left,top)} ${point(left,bottom)} ${point(right,bottom)} ${point(right,bottom,depth)}Z"/>
        <path class="bevel" d="M${point(left,bottom,depth)}L${point(left,bottom)} ${point(right,bottom)} ${point(right,bottom,depth)}Z"/>` : ""}
      <path class="face" d="${outline(left,top,w-2*gap,h-2*gap,depth)}"/>
      ${show ? `<g transform="translate(${centre}) rotate(${spatial ? -18 : 0})">
        <text y="${showSize ? -2 : 5}">${name}</text>
        ${showSize ? `<text class="measure" y="16">${w} × ${h}</text>` : ""}</g>` : ""}
    </g>`;
  }

  // Cut holes for the full footprints, not the inset faces: display gaps aren't waste.
  const surface = outline(0,0,width,height,depth);
  const holes = tiles.map(p => outline(p.x,p.y,p.width,p.height,depth)).join("");
  const tl = point(0,0,depth), tr = point(width,0,depth), bl = point(0,height,depth);
  const guides = dimension(tl,tr,width,-13) +
    (spatial ? dimension(tl,bl,height,15) : dimension(bl,tl,height,-13));
  return `<g class="plane ${spatial ? "spatial" : "flat"}" data-scale="${scale}">
    ${guides}
    <path class="base" d="${outline(0,0,width,height,0)}"/>
    <path class="waste" fill-rule="evenodd" d="${surface}${holes}"/>
    ${tiles.map(tile).join("")}
    <path class="orbit" pathLength="1" d="${surface}"/>
  </g>`;
}

export function drawing(job, spatial = false) {
  const {width, height} = job.sheet;
  const w = job.turned ? job.part_h : job.part_w, h = job.turned ? job.part_w : job.part_h;
  const parts = Array.from({length:job.qty}, (_,i) => ({
    x:(i % job.cols) * (w + job.kerf), y:Math.floor(i / job.cols) * (h + job.kerf),
    width:w, height:h, name:String(i+1).padStart(2, "0"), type:"part"
  }));
  const returns = job.pieces.filter(p => job.state !== "Closed" || p.child)
    .map(p => ({...p, name:p.code, type:"return"}));
  const tiles = [...parts, ...returns];
  const area = width * height;
  const kept = returns.reduce((total, p) => total + p.width * p.height, 0);
  const size = `${width} × ${height} mm`;
  const groups = [["part","Parts",job.product_area], ["return","Offcuts",kept],
    ["waste","Trim / loss",area-job.product_area-kept]];
  const caption = `${job.qty} ${job.qty === 1 ? "part" : "parts"} of ${w} by ${h} mm on a ${width} by ${height} mm sheet, ${job.split} first trim. ` +
    returns.map(p => `Offcut ${p.code}: ${p.width} by ${p.height} mm.`).join(" ");
  return `<div class="cut-map" data-view="${spatial ? "spatial" : "flat"}">
    <div class="map-stage">
      <svg class="drawing" viewBox="0 0 720 356" role="img" aria-label="${caption}">
        <defs>
          <linearGradient id="cut-mint" x2="0.6" y2="1">
            <stop stop-color="#dcffa3"/><stop offset="1" stop-color="#88e2b3"/>
          </linearGradient>
          <linearGradient id="cut-amber" x2="0.6" y2="1">
            <stop stop-color="#ffe2a1"/><stop offset="1" stop-color="#ffab75"/>
          </linearGradient>
          <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse">
            <path d="M0 7L7 0" stroke="#ffaf73" stroke-width="2"/>
          </pattern>
        </defs>
        ${plane(job,tiles,true)}${plane(job,tiles,false)}
      </svg>
    </div>
    <div class="map-reading"><span role="status" data-size="${size}">${size}</span><span>${job.kerf} mm kerf</span></div>
    <div class="map-tools">
      <div class="legend" role="group" aria-label="Highlight sheet areas">
        ${groups.map(([key,label,value])=>`<button type="button" data-layer="${key}" aria-pressed="false"
          title="Highlight ${label.toLowerCase()}" data-area="${label} · ${value.toLocaleString("en-IN")} mm²">
          ${label} <b>${(100*value/area).toFixed(1)}%</b></button>`).join("")}
      </div>
      <div class="views" role="group" aria-label="Sheet view">
        <button type="button" data-projection="spatial" aria-pressed="${spatial}">3D</button>
        <button type="button" data-projection="flat" aria-pressed="${!spatial}">Plan</button>
      </div>
      <button class="replay icon" type="button" data-replay aria-label="Replay layout" title="Replay layout">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 2 8M4 4v6h6"/><path d="m11 9 5 3-5 3z"/></svg>
      </button>
    </div>
  </div>`;
}

export function changeDrawing(button) {
  const map = button.closest(".cut-map");
  const {layer, projection} = button.dataset;
  if (layer) {
    map.dataset.highlight = map.dataset.highlight === layer ? "" : layer;
    const reading = map.querySelector(".map-reading [role=status]");
    reading.textContent = map.dataset.highlight ? button.dataset.area : reading.dataset.size;
    for (const key of map.querySelectorAll("[data-layer]")) {
      key.setAttribute("aria-pressed", key.dataset.layer === map.dataset.highlight);
    }
  } else if (projection) {
    if (map.dataset.view === projection) return;
    // Start the new view in the old view's coordinate system, then settle at 1:1.
    const ratio = map.querySelector(".spatial").dataset.scale / map.querySelector(".flat").dataset.scale;
    const tilt = new DOMMatrix([...angle3D.map(n => n * ratio), 0, -depth3D]);
    map.style.setProperty("--start-view", (projection === "flat" ? tilt : tilt.inverse()).toString());
    map.classList.add("pivoting");
    map.dataset.view = projection;
    for (const view of map.querySelectorAll("[data-projection]")) {
      view.setAttribute("aria-pressed", view === button);
    }
  } else {
    map.classList.remove("pivoting");
    for (const animation of map.querySelector(".drawing").getAnimations({subtree:true})) {
      if (!(animation instanceof CSSAnimation)) continue;
      animation.currentTime = 0;
      animation.play();
    }
  }
}
