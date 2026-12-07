(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var LIM = window.PHAGOS_LIMITS || { maxProteinLen: 10000, maxCdsLen: 30000, maxFastaBytes: 200000 };

  var yr = $("year"); if (yr) yr.textContent = new Date().getFullYear();
  var toggle = document.querySelector(".nav-toggle"), links = $("nav-links");
  if (toggle && links) toggle.addEventListener("click", function () {
    var open = links.classList.toggle("open");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  });

  /* ---------- codon table ---------- */
  var B = "TCAG", AA = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG";
  var CODON = {};
  for (var i = 0, n = 0; i < 4; i++) for (var j = 0; j < 4; j++) for (var k = 0; k < 4; k++) CODON[B[i] + B[j] + B[k]] = AA[n++];
  function translate(dna) {
    var out = "";
    for (var p = 0; p + 3 <= dna.length; p += 3) out += CODON[dna.substr(p, 3)] || "X";
    return out;
  }

  /* ---------- FASTA parsing ---------- */
  function parseFasta(text) {
    var recs = [], cur = null;
    String(text || "").replace(/\r/g, "").split("\n").forEach(function (line) {
      line = line.trim();
      if (!line) return;
      if (line[0] === ">") { cur = { header: line.slice(1).trim(), seq: "" }; recs.push(cur); }
      else {
        if (!cur) { cur = { header: "", seq: "" }; recs.push(cur); }
        cur.seq += line.replace(/\s+/g, "");
      }
    });
    return recs;
  }

  /* ---------- checks ---------- */
  function validate(pText, dText) {
    var checks = [], pr = parseFasta(pText), dr = parseFasta(dText);
    function add(ok, label, detail) { checks.push({ ok: ok, label: label, detail: detail || "" }); return ok; }

    var pHave = add(pr.length > 0 && pr[0].seq.length > 0, "Protein sequence provided");
    var dHave = add(dr.length > 0 && dr[0].seq.length > 0, "Coding DNA sequence provided");
    var protein = "", dna = "";

    if (pHave) {
      add(pr.length === 1, "Protein FASTA has a single record", pr.length === 1 ? "" : pr.length + " records found; provide one.");
      protein = pr[0].seq.toUpperCase().replace(/\*$/, "");
      var badP = protein.match(/[^ACDEFGHIKLMNPQRSTVWY]/g);
      add(!badP, "Protein uses only the 20 standard amino acids", badP ? "Unsupported characters: " + uniq(badP).join(", ") : "");
      add(protein.length <= LIM.maxProteinLen, "Protein length within limit (" + LIM.maxProteinLen + " aa)", protein.length + " aa");
    }
    if (dHave) {
      add(dr.length === 1, "DNA FASTA has a single record", dr.length === 1 ? "" : dr.length + " records found; provide one.");
      dna = dr[0].seq.toUpperCase();
      var badD = dna.match(/[^ACGT]/g);
      add(!badD, "DNA uses only A, C, G, T", badD ? "Unsupported characters: " + uniq(badD).join(", ") : "");
      add(dna.length % 3 === 0, "DNA length is a multiple of 3", dna.length + " nt");
      add(dna.length <= LIM.maxCdsLen, "DNA length within limit (" + LIM.maxCdsLen + " nt)", dna.length + " nt");
    }
    if (pHave && dHave && !/[^ACGT]/.test(dna) && dna.length % 3 === 0) {
      var tr = translate(dna);
      if (tr.length && tr[tr.length - 1] === "*") tr = tr.slice(0, -1);
      var inner = tr.indexOf("*") !== -1;
      add(!inner, "No internal stop codons in the DNA", inner ? "Stop codon at codon " + (tr.indexOf("*") + 1) : "");
      var match = tr === protein;
      var detail = "";
      if (!match) {
        var m = 0; while (m < tr.length && m < protein.length && tr[m] === protein[m]) m++;
        detail = tr.length !== protein.length ? "Translated DNA is " + tr.length + " aa, protein is " + protein.length + " aa." : "First difference at residue " + (m + 1) + ".";
      }
      add(match, "DNA translates exactly to the protein", detail);
    }
    var ok = checks.length > 0 && checks.every(function (c) { return c.ok; });
    return { ok: ok, checks: checks, protein: protein, dna: dna, pHeader: pr[0] && pr[0].header, dHeader: dr[0] && dr[0].header };
  }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }).slice(0, 8); }

  /* ---------- rendering ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function renderChecks(checks) {
    $("check-list").innerHTML = checks.map(function (c) {
      return '<li class="' + (c.ok ? "pass" : "fail") + '"><span>' + esc(c.label) + (c.detail ? "<small>" + esc(c.detail) + "</small>" : "") + "</span></li>";
    }).join("");
  }
  function showError(msg) { $("result-body").innerHTML = '<div class="error-box">' + esc(msg) + "</div>"; }
  function modelLabel(v) { return v === "integrated" ? "Integrated Random Forest" : "Nucleotide/Codon Random Forest"; }

  function renderResult(d, model, v) {
    var raw = d.recorded_target_association_score;
    if (typeof raw !== "number" || !isFinite(raw)) { showError("The service replied, but no score was included. Nothing was predicted."); return; }
    var pct = Math.max(0, Math.min(1, raw)) * 100;
    var rows = [["Model", modelLabel(d.model || model)]];
    if (d.feature_count) rows.push(["Features used", d.feature_count]);
    rows.push(["Protein length", (d.protein_length_aa || v.protein.length) + " aa"]);
    rows.push(["DNA length", (d.cds_length_nt || v.dna.length) + " nt"]);
    if (d.training_records) rows.push(["Training records", d.training_records]);
    if (d.recorded_positive_training_labels) rows.push(["Recorded positive labels", d.recorded_positive_training_labels]);
    $("result-body").innerHTML =
      '<div class="score-big">' + raw.toFixed(3) + '</div>' +
      '<div class="score-track" aria-hidden="true"><span style="width:0"></span></div>' +
      '<p class="muted-text small">Recorded <em>A. baumannii</em> association ranking score (0 to 1). It is a computational ranking signal, not an experimentally confirmed infection probability or a calibrated probability.</p>' +
      '<dl class="result-meta">' + rows.map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl>";
    var bar = $("result-body").querySelector(".score-track span");
    requestAnimationFrame(function () { bar.style.width = pct + "%"; });
  }

  /* ---------- file loading ---------- */
  function wireFile(inputId, areaId, nameId) {
    $(inputId).addEventListener("change", function (e) {
      var f = e.target.files[0]; if (!f) return;
      if (f.size > LIM.maxFastaBytes) { $(nameId).textContent = f.name + " is too large (max " + Math.round(LIM.maxFastaBytes / 1000) + " KB)"; return; }
      var r = new FileReader();
      r.onload = function () { $(areaId).value = r.result; $(nameId).textContent = f.name; };
      r.onerror = function () { $(nameId).textContent = "Could not read " + f.name; };
      r.readAsText(f);
    });
  }
  wireFile("protein-file", "protein-input", "protein-file-name");
  wireFile("dna-file", "dna-input", "dna-file-name");

  $("clear-btn").addEventListener("click", function () {
    $("protein-input").value = ""; $("dna-input").value = "";
    $("protein-file-name").textContent = "or paste below"; $("dna-file-name").textContent = "or paste below";
    $("protein-file").value = ""; $("dna-file").value = "";
    $("check-list").innerHTML = '<li class="idle">Checks appear here when you click Predict.</li>';
    $("result-body").innerHTML = '<p class="muted-text">No prediction yet.</p>';
  });

  /* ---------- submit ---------- */
  $("predict-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = validate($("protein-input").value, $("dna-input").value);
    renderChecks(v.checks);
    if (!v.ok) { showError("Prediction not run: please fix the failed checks first."); return; }

    var base = (window.PHAGOS_API_BASE || "").replace(/\/+$/, "");
    if (!base) { showError("Your sequences passed the input checks, but the prediction service is not connected yet, so no score was produced."); return; }
    if (!/^https:\/\//.test(base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) { showError("The prediction service address in predict-config.js must start with https://. No score was produced."); return; }

    var model = document.querySelector('input[name="model"]:checked').value;
    var btn = $("run-btn"); btn.disabled = true; btn.textContent = "Running...";
    $("result-body").innerHTML = '<p class="muted-text">Running the model. The first request can take up to a minute while the service wakes up.</p>';

    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 90000);
    fetch(base + "/predict", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
      body: JSON.stringify({ cds_sequence: v.dna, protein_sequence: v.protein, model: model })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) { return { ok: res.ok, d: d }; });
    }).then(function (r) {
      if (!r.ok) {
        var det = r.d && r.d.detail;
        var msg = typeof det === "string" ? det : (Array.isArray(det) ? det.map(function (x) { return x.msg || JSON.stringify(x); }).join("; ") : "The service rejected the request.");
        showError("The model service could not run this prediction: " + msg);
        return;
      }
      renderResult(r.d, model, v);
    }).catch(function (err) {
      showError(err && err.name === "AbortError" ? "The service took too long to respond. Please try again." : "Could not reach the prediction service. No score was produced.");
    }).then(function () { clearTimeout(timer); btn.disabled = false; btn.textContent = "Predict"; });
  });
})();
