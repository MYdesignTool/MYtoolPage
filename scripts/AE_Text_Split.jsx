// AE Text Split — standalone ExtendScript, no plug-ins or network required.
// Install in Scripts/ScriptUI Panels, or run as a floating palette. AE 2023 (23.x) or newer.
(function (host) {
    function source(layer) {
        var group = layer.property("ADBE Text Properties");
        return group && group.property("ADBE Text Document");
    }

    function hasComposedLines(doc) {
        return typeof doc.composedLineRange === "function" &&
            typeof doc.composedLineCount === "number";
    }

    function manualLineRanges(s) {
        var ranges = [], m, start = 0;
        var breaks = /\r\n|[\r\n\x03\x0B\u2028\u2029]/g;
        while ((m = breaks.exec(s)) !== null) {
            ranges.push([start, m.index]);
            start = breaks.lastIndex;
        }
        ranges.push([start, s.length]);
        return ranges;
    }

    function lineRanges(doc) {
        var ranges = [], s = doc.text, i, r, end;
        if (!hasComposedLines(doc)) return manualLineRanges(s);
        for (i = 0; i < doc.composedLineCount; i++) {
            r = doc.composedLineRange(i, i + 1);
            end = r.characterEnd;
            while (end > r.characterStart && /[\r\n\x03\x0B\u2028\u2029]/.test(s.charAt(end - 1))) end--;
            ranges.push([r.characterStart, end]);
        }
        return ranges;
    }

    // Keep surrogate pairs, common combining marks, emoji modifiers and ZWJ sequences together.
    function codePoint(s, index) {
        var hi = s.charCodeAt(index), lo = s.charCodeAt(index + 1);
        return hi >= 0xD800 && hi <= 0xDBFF && lo >= 0xDC00 && lo <= 0xDFFF
            ? 0x10000 + (hi - 0xD800) * 1024 + lo - 0xDC00 : hi;
    }

    function nextCharacter(s, i) {
        var c = codePoint(s, i), j = i + (c > 0xFFFF ? 2 : 1), n;
        if (c >= 0x1F1E6 && c <= 0x1F1FF) {
            n = codePoint(s, j);
            if (n >= 0x1F1E6 && n <= 0x1F1FF) j += 2;
        }
        while (j < s.length) {
            n = codePoint(s, j);
            if (n === 0x200D && j + 1 < s.length) {
                j++;
                j += codePoint(s, j) > 0xFFFF ? 2 : 1;
            } else if ((n >= 0x0300 && n <= 0x036F) ||
                (n >= 0x1AB0 && n <= 0x1AFF) || (n >= 0x1DC0 && n <= 0x1DFF) ||
                n === 0x0E31 || (n >= 0x0E33 && n <= 0x0E3A) ||
                (n >= 0x0E47 && n <= 0x0E4E) ||
                n === 0x0EB1 || (n >= 0x0EB3 && n <= 0x0EBC) ||
                (n >= 0x0EC8 && n <= 0x0ECE) ||
                (n >= 0xFE00 && n <= 0xFE0F) || n === 0x20E3 ||
                (n >= 0x1F3FB && n <= 0x1F3FF) ||
                (n >= 0xE0100 && n <= 0xE01EF)) {
                j += n > 0xFFFF ? 2 : 1;
            } else break;
        }
        return j;
    }

    function pieces(text, start, end, mode) {
        var s = text.substring(start, end), result = [], i, j, m;
        if (!/[^\s\u200B\u3000]/.test(s)) return result;
        if (mode === 2) return [[start, end]];
        if (mode === 1) {
            var words = /[^\s\u200B\u3000]+/g;
            while ((m = words.exec(s)) !== null)
                result.push([start + m.index, start + words.lastIndex]);
        } else {
            for (i = 0; i < s.length; i = j) {
                j = nextCharacter(s, i);
                if (/[^\s\u200B\u3000]/.test(s.substring(i, j))) result.push([start + i, start + j]);
            }
        }
        return result;
    }

    function fragment(prop, t, a, b) {
        var d = prop.valueAtTime(t, false), s = d.text;
        if (typeof d.characterRange === "function") {
            if (b < s.length) d.characterRange(b, s.length).text = "";
            if (a > 0) d.characterRange(0, a).text = "";
        } else {
            d.text = s.substring(a, b);
        }
        d.justification = ParagraphJustification.LEFT_JUSTIFY;
        return d;
    }

    function numeric(n) { return typeof n === "number" && isFinite(n) && Math.abs(n) < 1e10; }
    function baseline(arr, line) {
        var i = 4 * line;
        if (!arr || !numeric(arr[i]) || !numeric(arr[i + 1]) || !numeric(arr[i + 2]) ||
            !numeric(arr[i + 3])) return null;
        return [arr[i], arr[i+1], arr[i+2] - arr[i]];
    }
    // Widen only the editable copy or measurement layer, never the original.
    // AE can recompose a fragment differently than the line it came from.
    function setSingleLine(prop, doc) {
        var v, rows, p, w, h, size, end, i;
        size = doc.boxText ? doc.boxTextSize : null;
        for (i = 0; i < 7; i++) {
            prop.setValue(doc);
            v = prop.value;
            rows = v.baselineLocs;
            p = baseline(rows, 0);
            end = (v.composedLineCount === 1 && typeof v.composedLineRange === "function")
                ? v.composedLineRange(0, 1).characterEnd : v.text.length;
            if (p && v.composedLineCount <= 1 && rows.length <= 4 &&
                !/[^\s\u200B\u3000]/.test(v.text.substring(end))) return p;
            if (p && typeof v.composedLineCount === "undefined" && rows.length === 4) return p;
            if (!size) break;
            w = Math.min(30000, Math.max(size[0] + 32, size[0] * 2));
            h = !p || v.composedLineCount === 1 ?
                Math.min(30000, Math.max(size[1] + 32, size[1] * 2)) : size[1];
            if (w <= size[0] && h <= size[1]) break;
            size = [Math.max(w, size[0]), Math.max(h, size[1])];
            doc.boxTextSize = size;
        }
        throw new Error("无法保留这一行的排版，可勾选「保留完整文字动画」后重试。");
    }

    function add(comp, doc) {
        return doc.boxText ? comp.layers.addBoxText(doc.boxTextSize) : comp.layers.addText("");
    }

    var maskName = "Text Split | Visibility", layoutName = "Text Split | Layout";
    function checkOriginal(layer) {
        var animators = layer.property("ADBE Text Properties").property("ADBE Text Animators");
        if (animators.property(maskName) || animators.property(layoutName))
            throw new Error("请选中保留的原文本层，不要再次拆分输出层。");
    }

    function copiedAnimator(layer, name, propertyName, value) {
        var anim = layer.property("ADBE Text Properties").property("ADBE Text Animators")
            .addProperty("ADBE Text Animator");
        anim.name = name;
        anim.property("ADBE Text Animator Properties").addProperty(propertyName).setValue(value);
        var selectors = anim.property("ADBE Text Selectors");
        while (selectors.numProperties > 0) selectors.property(1).remove();
        return selectors;
    }

    function split(comp, layer, mode) {
        var t = comp.time, p = source(layer), d = p.valueAtTime(t, false);
        if (!/[^\s\u200B\u3000]/.test(d.text)) return [];
        if (layer.locked) throw new Error("图层已锁定。");
        if (layer.isTrackMatte || layer.hasTrackMatte) throw new Error("不拆分轨道遮罩及使用轨道遮罩的图层。");
        checkOriginal(layer);
        if ((typeof LineOrientation !== "undefined" && d.lineOrientation &&
            d.lineOrientation !== LineOrientation.HORIZONTAL) ||
            (typeof ParagraphDirection !== "undefined" &&
            d.direction === ParagraphDirection.DIRECTION_RIGHT_TO_LEFT)) {
            throw new Error("此版本只处理横排、从左到右的文本。");
        }
        // Before 24.3 AE does not expose the character offsets of wrapped box text.
        // Do not guess placement or flatten the source to point text.
        if (d.boxText && !hasComposedLines(d))
            throw new Error("此 AE 版本无法准确重排可编辑的段落副本。请勾选「保留完整文字动画」，或改用点文本。");
        var lines = lineRanges(d), original = d.baselineLocs;
        var probe = null, out = [], enabled = layer.enabled;
        var i, j, rr, units, unit, child, base, own, dx, cp, childText, x, y;
        try {
            if (mode !== 2) {
                probe = add(comp, d);
                probe.enabled = false;
                probe.moveToEnd();
                cp = source(probe);
            }
            for (i = 0; i < lines.length; i++) {
                rr = lines[i];
                base = baseline(original, i);
                if (!base) continue;
                units = pieces(d.text, rr[0], rr[1], mode);
                for (j = 0; j < units.length; j++) {
                    unit = units[j];
                    child = layer.duplicate();
                    out.push(child);
                    child.enabled = false;
                    child.moveToEnd();
                    childText = source(child);
                    if (childText.expressionEnabled) childText.expressionEnabled = false;
                    for (var k = childText.numKeys; k > 0; k--) childText.removeKey(k);
                    own = setSingleLine(childText, fragment(p, t, unit[0], unit[1]));
                    dx = 0;
                    if (unit[0] > rr[0]) {
                        dx = setSingleLine(cp, fragment(p, t, rr[0], unit[1]))[2] - own[2];
                    }
                    child.name = layer.name + " [" + out.length + "] " +
                        d.text.substring(unit[0], unit[1]).replace(/^\s+|\s+$/g, "").substring(0, 55);
                    x = base[0] + dx - own[0];
                    y = base[1] - own[1];
                    if (Math.abs(x) > 0.001 || Math.abs(y) > 0.001)
                        copiedAnimator(child, layoutName, "ADBE Text Position 3D", [x, y, 0]);
                }
            }
            for (i = 0; i < out.length; i++) {
                out[i].moveBefore(layer);
                out[i].enabled = enabled;
                if (layer.solo) out[i].solo = true;
            }
            if (out.length) layer.enabled = false;
            return out;
        } catch (e) {
            for (i = out.length - 1; i >= 0; i--) out[i].remove();
            throw e;
        } finally {
            if (probe) probe.remove();
        }
    }



    // Indices for AE's selector. Keep alternatives for line-break and Unicode
    // counting differences, and select a matching count via textTotal.
    function indexMap(s, kind, keepBreaks, skipZeroWidth) {
        var map = [0], i = 0, n = 0, j, k, c;
        while (i < s.length) {
            c = s.charAt(i);
            if ((!keepBreaks && /[\r\n\x03\x0B\u2028\u2029]/.test(c)) ||
                (skipZeroWidth && c === "\u200B")) {
                map[++i] = n;
                continue;
            }
            j = kind === 0 ? i + 1 : kind === 1 ?
                i + (codePoint(s, i) > 0xFFFF ? 2 : 1) : nextCharacter(s, i);
            for (k = i + 1; k < j; k++) map[k] = n;
            map[j] = ++n;
            i = j;
        }
        return map;
    }

    function amountExpression(maps, a, b) {
        var i, m, count, cases = [];
        var expression = "", seen = {};
        for (i = 0; i < maps.length; i++) {
            m = maps[i];
            count = m[m.length - 1];
            if (seen[count]) continue;
            seen[count] = true;
            cases.push([count, m[a], m[b]]);
        }
        for (i = 0; i < cases.length; i++) {
            m = cases[i];
            expression += "textTotal == " + m[0] + " ? (textIndex > " +
                m[1] + " && textIndex <= " + m[2] + " ? 0 : 100) : ";
        }
        // Text changes keep the chosen ordinal range, rather than hiding the whole layer.
        m = cases[0];
        return expression + "(textIndex > " + m[1] + " && textIndex <= " + m[2] + " ? 0 : 100);";
    }

    function preservedPlan(d, mode) {
        var s = d.text, lines = lineRanges(d), units = [], nativeLines = false;
        var legacyBoxLines = mode === 2 && d.boxText && !hasComposedLines(d);
        var line, i, j, rows, count, hasBlank = false;
        for (i = 0; i < lines.length; i++) {
            line = pieces(s, lines[i][0], lines[i][1], mode);
            if (!line.length) hasBlank = true;
            for (j = 0; j < line.length; j++) units.push(line[j]);
        }
        if (legacyBoxLines) {
            // AE's expression selector can address composed lines even on old hosts.
            // When blank rows make their ordinal ambiguous, keep whole manual lines
            // via the character selector instead of guessing visual row indices.
            rows = d.baselineLocs;
            count = rows && rows.length % 4 === 0 ? rows.length / 4 : 0;
            if (!count || count < lines.length) hasBlank = true;
            for (i = 0; i < count; i++) if (!baseline(rows, i)) hasBlank = true;
            if (!hasBlank) {
                nativeLines = true;
                units = [];
                for (i = 0; i < count; i++) units.push(null);
            }
        } else {
            nativeLines = mode === 2 && !hasBlank && units.length === lines.length;
        }
        return {units:units, nativeLines:nativeLines, manualFallback:legacyBoxLines && !nativeLines};
    }

    function preserveSplit(comp, layer, mode, notes) {
        var prop = source(layer), d = prop.valueAtTime(comp.time, false);
        var s = d.text;
        if (!/[^\s\u200B\u3000]/.test(s)) return [];
        if (layer.locked) throw new Error("图层已锁定。");
        if (layer.isTrackMatte || layer.hasTrackMatte) throw new Error("不拆分轨道遮罩及使用轨道遮罩的图层。");
        checkOriginal(layer);
        var plan = preservedPlan(d, mode), maps = [], units = plan.units, i;
        if (!units.length) return [];
        var nativeLines = plan.nativeLines;
        if (!nativeLines) {
            for (i = 0; i < 3; i++) maps.push(indexMap(s, i, false, false));
            if (s.indexOf("\u200B") !== -1)
                for (i = 0; i < 3; i++) maps.push(indexMap(s, i, false, true));
            for (i = 0; i < 3; i++) maps.push(indexMap(s, i, true, false));
        }
        var out = [], copy, selectors, selector, basedOn, amount, expression;
        var enabled = layer.enabled, originalName = layer.name;
        try {
            for (i = 0; i < units.length; i++) {
                copy = layer.duplicate();
                out.push(copy);
                copy.enabled = false;
                copy.moveToEnd();
                copy.name = originalName + " [" + (i + 1) + "] " +
                    (units[i] ? s.substring(units[i][0], units[i][1])
                        .replace(/^\s+|\s+$/g, "").substring(0, 55) : "第 " + (i + 1) + " 行");
                selectors = copiedAnimator(copy, maskName, "ADBE Text Opacity", 0);
                selector = selectors.addProperty("ADBE Text Expressible Selector");
                basedOn = selector.property("ADBE Text Range Type2");
                if (!basedOn) throw new Error("无法设置文字选择器的分组方式。");
                basedOn.setValue(nativeLines ? 4 : 1); // Lines or characters (including spaces).
                amount = selector.property("ADBE Text Expressible Amount");
                if (!amount || !amount.canSetExpression) throw new Error("无法创建文字可见范围。");
                expression = nativeLines ? "textIndex == " + (i + 1) + " ? 0 : 100;" :
                    amountExpression(maps, units[i][0], units[i][1]);
                amount.expression = expression;
                if (!amount.expressionEnabled || amount.expressionError)
                    throw new Error("文字可见范围表达式无法运行。");
            }
            for (i = 0; i < out.length; i++) {
                out[i].moveBefore(layer);
                out[i].enabled = enabled;
                if (layer.solo) out[i].solo = true;
            }
            layer.enabled = false;
            if (plan.manualFallback && notes) notes.manualLines = true;
            return out;
        } catch (e) {
            for (i = out.length - 1; i >= 0; i--) out[i].remove();
            throw e;
        }
    }

    var ui = (typeof Panel !== "undefined" && host instanceof Panel)
        ? host : new Window("palette", "文本拆分", undefined, {resizeable:true});
    ui.orientation = "column";
    ui.alignChildren = ["fill", "top"];
    ui.spacing = 6;
    ui.margins = 8;
    var buttons = ui.add("group");
    var byCharacter = buttons.add("button", undefined, "按字");
    var byWord = buttons.add("button", undefined, "按词");
    var byLine = buttons.add("button", undefined, "按行");
    byCharacter.helpTip = "每个非空白字符生成一层。";
    byWord.helpTip = "按空白或零宽空格分组，不自动识别中文或泰语词语。";
    byLine.helpTip = "点文本按行拆分。AE 23.x–24.2 的段落文本使用保留模式，遇到空行或无法确定视觉行时按手动换行分组。";
    var status = ui.add("statictext", undefined, "选中文本层，然后选择拆分方式。", {multiline:true});
    status.preferredSize = [245, 38];
    var keep = ui.add("checkbox", undefined, "保留完整文字动画");
    keep.value = true;
    keep.helpTip = "开启：每层仅显示一段，源文本保留全文。关闭：真正分割源文本，仍保留图层样式和变换关键帧，但文字选择器按新文本计算。";
    function message(s) {
        status.text = s;
        status.helpTip = s;
    }

    function run(mode) {
        var comp = app.project && app.project.activeItem;
        if (!(comp instanceof CompItem)) { message("请先打开一个合成。"); return; }
        var selected = comp.selectedLayers, layers = [], i, j, batch;
        for (i = 0; i < selected.length; i++) if (selected[i] instanceof TextLayer) layers.push(selected[i]);
        if (!layers.length) { message("请在时间轴上选中文本层。"); return; }
        var errors = [], created = [], skipped = 0, dynamic = false, notes = {};
        app.beginUndoGroup("Split Text Layers");
        try {
            for (i = 0; i < layers.length; i++) {
                try {
                    var src = source(layers[i]);
                    var varies = src.numKeys > 0 || src.expressionEnabled;
                    batch = keep.value ? preserveSplit(comp, layers[i], mode, notes) : split(comp, layers[i], mode);
                    if (batch.length && varies) dynamic = true;
                    if (!batch.length) skipped++;
                    for (j = 0; j < batch.length; j++) created.push(batch[j]);
                } catch (e) { errors.push(layers[i].name + "：" + (e.message || e)); }
            }
            for (i = 0; i < selected.length; i++) selected[i].selected = true;
            if (created.length) {
                for (i = 0; i < selected.length; i++) selected[i].selected = false;
                for (i = 0; i < created.length; i++) created[i].selected = true;
            }
        } finally { app.endUndoGroup(); }
        var result = created.length ? "已生成 " + created.length + " 个文本层。" : "没有生成新文本层。";
        if (skipped) result += " 跳过 " + skipped + " 个空层。";
        if (errors.length) {
            result += " " + errors.length + " 个未拆分。";
            message(result + "\n" + errors[0]);
            status.helpTip = result + "\n" + errors.join("\n");
        } else {
            if (notes.manualLines) result += "\n旧版段落文本：本次按手动换行分组。";
            else if (dynamic) result += keep.value ? "\n拆分范围按当前帧确定。" : "\n源文本已取当前帧。";
            message(result);
        }
    }
    byCharacter.onClick = function () { run(0); };
    byWord.onClick = function () { run(1); };
    byLine.onClick = function () { run(2); };
    ui.onResizing = ui.onResize = function () { this.layout.resize(); };
    ui.layout.layout(true);
    if (ui instanceof Window) ui.show();
}(this));
