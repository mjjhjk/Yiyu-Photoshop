// PS 多语言助手 3.0.2 · 基于 v2.0.3
var ML3=(function(){
    var LANGS = ["EN", "DE", "FR", "IT", "ES", "ZH"];
    var LANG_NAMES = { EN: "英语", DE: "德语", FR: "法语", IT: "意大利语", ES: "西班牙语", ZH: "简体中文" };
    var TARGETS = ["DE", "FR", "IT", "ES", "ZH"];
    // Photoshop 图层面板颜色标签（不是画布中文字颜色）。PS 2022 支持以下标签色。
    var LANG_LABEL_COLORS = { EN: "blue", DE: "yellowColor", FR: "violet", IT: "grain", ES: "orange", ZH: "red" };
    var LANG_LABEL_NAMES = { EN: "蓝色", DE: "黄色", FR: "紫色", IT: "绿色", ES: "橙色", ZH: "红色" };
    function getActiveDoc() {
        if (app.documents.length < 1) throw new Error("请先在 Photoshop 中打开一个 PSD 文件。");
        return app.activeDocument;
    }

    function collectLayers(container, result) {
        var i, layer;
        for (i = 0; i < container.layers.length; i++) {
            layer = container.layers[i];
            if (layer.typename === "LayerSet") {
                collectLayers(layer, result);
            } else if (layer.typename === "ArtLayer") {
                try {
                    if (layer.kind === LayerKind.TEXT) result.push(layer);
                } catch (e) {}
            }
        }
    }

    function getTextLayers(doc) {
        var result = [];
        collectLayers(doc, result);
        return result;
    }

    // 读取运行脚本时 Photoshop 图层面板中的选中图层。
    // Photoshop 2022 支持 targetLayersIDs；若该属性不可用，则回退到 targetLayers / activeLayer。
    function getSelectedTextLayers(doc) {
        var selectedIds = [];
        var seen = {};
        var i, desc, list, ref, layerDesc, layerRef;

        function addId(value) {
            if (value === undefined || value === null) return;
            var key = String(value);
            if (!seen[key]) {
                seen[key] = true;
                selectedIds.push(key);
            }
        }

        // Photoshop 的 targetLayersIDs 列表项目是图层引用，不是整数；通过 layerID 取出真实 ID。
        try {
            ref = new ActionReference();
            ref.putProperty(charIDToTypeID("Prpr"), stringIDToTypeID("targetLayersIDs"));
            ref.putEnumerated(charIDToTypeID("Dcmn"), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
            desc = executeActionGet(ref);
            var idsKey = stringIDToTypeID("targetLayersIDs");
            if (desc.hasKey(idsKey)) {
                list = desc.getList(idsKey);
                for (i = 0; i < list.count; i++) {
                    try {
                        layerRef = list.getReference(i);
                        addId(layerRef.getIdentifier(stringIDToTypeID("layerID")));
                    } catch (idReadError) {}
                }
            }
        } catch (targetIdsError) {}

        // 兼容回退：读取传统 targetLayers 索引，再反查每层的 layerID。
        if (selectedIds.length < 1) {
            try {
                ref = new ActionReference();
                ref.putEnumerated(charIDToTypeID("Dcmn"), charIDToTypeID("Ordn"), charIDToTypeID("Trgt"));
                desc = executeActionGet(ref);
                var targetKey = stringIDToTypeID("targetLayers");
                if (desc.hasKey(targetKey)) {
                    list = desc.getList(targetKey);
                    for (i = 0; i < list.count; i++) {
                        try {
                            var layerIndex = list.getReference(i).getIndex();
                            try { doc.backgroundLayer; } catch (noBackgroundLayer) { layerIndex = layerIndex + 1; }
                            var indexRef = new ActionReference();
                            indexRef.putIndex(charIDToTypeID("Lyr "), layerIndex);
                            layerDesc = executeActionGet(indexRef);
                            addId(layerDesc.getInteger(stringIDToTypeID("layerID")));
                        } catch (indexReadError) {}
                    }
                }
            } catch (targetLayersError) {}
        }

        // 单图层选择或多选读取失败时，回退到活动图层 ID。
        if (selectedIds.length < 1) {
            try { addId(doc.activeLayer.id); } catch (activeLayerError) {}
        }

        var allText = getTextLayers(doc);
        var selectedText = [];
        for (i = 0; i < allText.length; i++) {
            try {
                if (seen[String(allText[i].id)]) selectedText.push(allText[i]);
            } catch (layerIdError) {}
        }
        return selectedText;
    }

    function parseTag(layerName) {
        var name = String(layerName);
        // 新格式：语言前缀始终位于图层名称最前面，例如 [DE]_[ML_000001_DE_V] 主标题。
        var m = name.match(/^\[(EN|DE|FR|IT|ES|ZH)\]_\[ML_(\d{6})_(EN|DE|FR|IT|ES|ZH)_([VH])\]\s*/);
        if (m) {
            return { id: m[2], lang: m[3], vis: m[4], baseName: name.substring(m[0].length), legacy: false };
        }
        // 兼容 v1.0 旧格式；切换语言时自动迁移为新格式。
        m = name.match(/^\[ML_(\d{6})_(EN|DE|FR|IT|ES|ZH)_([VH])\]\s*/);
        if (!m) return null;
        return { id: m[1], lang: m[2], vis: m[3], baseName: name.substring(m[0].length), legacy: true };
    }

    function makeTag(id, lang, vis, baseName) {
        return "[" + lang + "]_[ML_" + id + "_" + lang + "_" + vis + "] " + baseName;
    }

    function setLayerLabelColor(layer, lang) {
        // 用图层 ID 设置 Photoshop 原生图层颜色标签，不修改画布中的文字填充色。
        // 采用 Photoshop ExtendScript 常用的 Action Manager setd / Lyr / Clr 方式。
        var colorName = LANG_LABEL_COLORS[lang];
        if (!colorName) throw new Error("未知语言颜色代码：" + lang);
        var layerId = Number(layer.id);
        if (!layerId || isNaN(layerId)) throw new Error("无法读取图层 ID。");

        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putIdentifier(charIDToTypeID("Lyr "), layerId);
        desc.putReference(charIDToTypeID("null"), ref);

        var colorDesc = new ActionDescriptor();
        colorDesc.putEnumerated(
            charIDToTypeID("Clr "),
            charIDToTypeID("Clr "),
            stringIDToTypeID(colorName)
        );
        desc.putObject(charIDToTypeID("T   "), charIDToTypeID("Lyr "), colorDesc);
        executeAction(charIDToTypeID("setd"), desc, DialogModes.NO);
        return true;
    }

    function scanDoc(doc) {
        var layers = getTextLayers(doc);
        var originals = [];
        var tagged = { EN: 0, DE: 0, FR: 0, IT: 0, ES: 0, ZH: 0 };
        var untagged = 0;
        var maxId = 0;
        var i, info, idNum;
        for (i = 0; i < layers.length; i++) {
            info = parseTag(layers[i].name);
            if (info) {
                tagged[info.lang]++;
                idNum = parseInt(info.id, 10);
                if (idNum > maxId) maxId = idNum;
                if (info.lang === "EN") originals.push({ layer: layers[i], id: info.id, vis: info.vis, baseName: info.baseName, source: layers[i].textItem.contents, isNew: false });
            } else {
                untagged++;
                originals.push({ layer: layers[i], id: null, vis: layers[i].visible ? "V" : "H", baseName: layers[i].name, source: layers[i].textItem.contents, isNew: true });
            }
        }
        return { allTextLayers: layers.length, originals: originals, tagged: tagged, untagged: untagged, maxId: maxId };
    }

    function pad(n, width) {
        var s = String(n);
        while (s.length < width) s = "0" + s;
        return s;
    }

    // -------------------- v2.0: rich text / XML-aware translation --------------------
    function getLayerTextKey(layer) {
        var ref = new ActionReference();
        ref.putIdentifier(stringIDToTypeID("layer"), Number(layer.id));
        var desc = executeActionGet(ref);
        var key = stringIDToTypeID("textKey");
        if (!desc.hasKey(key)) throw new Error("无法读取文字图层的 textKey。");
        return desc.getObjectValue(key);
    }

    function cloneActionDescriptor(desc) {
        var copy = new ActionDescriptor();
        copy.fromStream(desc.toStream());
        return copy;
    }

    function xmlEscape(value) {
        return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function codePointToString(cp) {
        if (cp <= 0xFFFF) return String.fromCharCode(cp);
        if (cp > 0x10FFFF) return "\uFFFD";
        cp -= 0x10000;
        return String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
    }

    function xmlDecode(value) {
        return String(value)
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/&#(\d+);/g, function (m, n) { return codePointToString(parseInt(n, 10)); })
            .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return codePointToString(parseInt(n, 16)); })
            .replace(/&nbsp;/gi, " ")
            .replace(/&amp;/g, "&");
    }

    // Normalize all Unicode spacing/formatting artifacts to a normal space before writing to Photoshop.
    // CR/LF are intentionally preserved as paragraph/line breaks. Replacements are one UTF-16 code unit
    // for one code unit so original textStyleRange character offsets remain aligned.
    function normalizeTranslationWhitespace(value) {
        return String(value)
            // Unicode separators (including narrow/no-break and ideographic spaces).
            .replace(/[\u00A0\u1680\u180E\u2000-\u200A\u202F\u205F\u3000]/g, " ")
            // Zero-width, joiner, directional and BOM formatting controls: they can render as tofu in some fonts.
            .replace(/[\u00AD\u034F\u061C\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, " ")
            // Tabs and non-line-break C0/C1 controls become ordinary spaces; CR and LF stay intact.
            .replace(/[\u0009\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, " ")
            // Common replacement / missing-glyph placeholder characters become spaces as requested.
            .replace(/[\uFFFD\u25A0\u25A1\u25AB\u25AF]/g, " ");
    }

    // Photoshop legacy JSX text uses CR (U+000D) as its paragraph/line separator.
    // DeepL responses commonly contain LF (U+000A), CRLF, NEL, LS or PS.
    // Canonicalize translated text before calculating formatting offsets and writing textKey.
    function normalizePhotoshopLineBreaks(value) {
        return String(value)
            .replace(/\r\n|\n|\u0085|\u2028|\u2029/g, "\r");
    }

    function findSuspiciousTextCharacters(value) {
        var s = String(value), found = [], i, c;
        for (i = 0; i < s.length; i++) {
            c = s.charCodeAt(i);
            if (c === 0xFFFD || c === 0x25A1 || c === 0x25A0 || c === 0x25AF || c === 0x25AB) {
                found.push("U+" + ("0000" + c.toString(16).toUpperCase()).slice(-4));
            }
        }
        return found;
    }

    function captureRichTextInfo(layer, sourceText) {
        var result = { ok: false, baseStream: null, styled: [], tagMap: {}, paragraphStream: null, paragraphCount: 0, maxSizePt: 0, warning: "" };
        try {
            var textKey = getLayerTextKey(layer);
            var styleKey = stringIDToTypeID("textStyleRange");
            if (!textKey.hasKey(styleKey)) throw new Error("文字样式范围不存在。");
            var list = textKey.getList(styleKey);
            if (list.count < 1) throw new Error("没有可读取的字符样式范围。");
            var entries = [], i;
            for (i = 0; i < list.count; i++) {
                var rd = list.getObjectValue(i);
                var from = rd.getInteger(stringIDToTypeID("from"));
                var to = rd.getInteger(stringIDToTypeID("to"));
                var st = rd.getObjectValue(stringIDToTypeID("textStyle"));
                try {
                    var sizeKey = stringIDToTypeID("size");
                    if (st.hasKey(sizeKey)) {
                        var styleSize = 0;
                        try { styleSize = st.getUnitDoubleValue(sizeKey); } catch (eUnitSize) { try { styleSize = st.getDouble(sizeKey); } catch (eDoubleSize) {} }
                        if (styleSize > result.maxSizePt) result.maxSizePt = styleSize;
                    }
                } catch (eStyleSize) {}
                entries.push({ from: Math.max(0, from), to: Math.min(sourceText.length, to), stream: st.toStream() });
            }
            var firstValid = 0;
            while (firstValid < entries.length && entries[firstValid].to <= entries[firstValid].from) firstValid++;
            if (firstValid >= entries.length) throw new Error("原文字样式范围没有有效字符区间。");
            result.baseStream = entries[firstValid].stream;
            var serial = 1;
            for (i = 0; i < entries.length; i++) {
                var e = entries[i];
                if (e.to <= e.from || e.stream === result.baseStream) continue;
                var tag = "fmt" + pad(serial, 4);
                serial++;
                result.styled.push({ from: e.from, to: e.to, tag: tag, stream: e.stream });
                result.tagMap[tag] = e.stream;
            }
            result.ok = true;
            var paraKey = stringIDToTypeID("paragraphStyleRange");
            if (textKey.hasKey(paraKey)) {
                var paraList = textKey.getList(paraKey);
                result.paragraphCount = paraList.count;
                if (paraList.count > 0) {
                    var firstPara = paraList.getObjectValue(0).getObjectValue(stringIDToTypeID("paragraphStyle"));
                    result.paragraphStream = firstPara.toStream();
                }
                if (paraList.count > 1) result.warning = "原文包含多个段落样式范围；译文将沿用首个段落样式，建议检查段落对齐/缩进。";
            }
        } catch (e) {
            result.warning = "无法完整读取原文字样式：" + (e.message || e);
        }
        return result;
    }

    function buildTranslationMarkup(item) {
        item.richInfo = captureRichTextInfo(item.layer, item.source);
        var info = item.richInfo;
        var text = normalizeTranslationWhitespace(String(item.source));
        var out = "<mlroot>";
        var cursor = 0, i;
        if (info.ok && info.styled.length > 0) {
            info.styled.sort(function (a, b) { return a.from - b.from; });
            for (i = 0; i < info.styled.length; i++) {
                var seg = info.styled[i];
                if (seg.from < cursor) {
                    info.warning = "原文格式区间有重叠，部分局部格式无法自动映射。";
                    continue;
                }
                out += xmlEscape(text.substring(cursor, seg.from));
                out += "<" + seg.tag + ">" + xmlEscape(text.substring(seg.from, seg.to)) + "</" + seg.tag + ">";
                cursor = seg.to;
            }
        }
        out += xmlEscape(text.substring(cursor));
        out += "</mlroot>";
        return out;
    }

    function parseTranslatedMarkup(markup, item) {
        var info = item.richInfo || { ok: false, tagMap: {}, warning: "未取得原文格式信息。" };
        var raw = String(markup);
        var rx = /<(fmt\d{4})>([\s\S]*?)<\/\1>/g;
        var plain = "", cursor = 0, match, ranges = [], found = {};
        function appendDecoded(text) {
            var decoded = xmlDecode(text);
            // A line break may be split by an inline XML formatting tag.
            // Avoid turning a CR + LF split across adjacent parser chunks into a blank paragraph.
            if (plain.length > 0 && plain.charAt(plain.length - 1) === "\r" && decoded.charAt(0) === "\n") {
                decoded = decoded.substring(1);
            }
            decoded = normalizePhotoshopLineBreaks(decoded);
            plain += normalizeTranslationWhitespace(decoded);
        }
        while ((match = rx.exec(raw)) !== null) {
            var before = raw.substring(cursor, match.index).replace(/<\/?mlroot>/g, "");
            before = before.replace(/<[^>]+>/g, "");
            appendDecoded(before);
            var start = plain.length;
            var body = match[2].replace(/<[^>]+>/g, "");
            appendDecoded(body);
            var end = plain.length;
            var tag = match[1];
            if (info.tagMap && info.tagMap[tag]) {
                ranges.push({ from: start, to: end, tag: tag, stream: info.tagMap[tag] });
                found[tag] = true;
            }
            cursor = rx.lastIndex;
        }
        var tail = raw.substring(cursor).replace(/<\/?mlroot>/g, "").replace(/<[^>]+>/g, "");
        appendDecoded(tail);
        var missing = [];
        var k;
        if (info.tagMap) {
            for (k in info.tagMap) if (info.tagMap.hasOwnProperty(k) && !found[k]) missing.push(k);
        }
        var suspicious = findSuspiciousTextCharacters(plain);
        var warningText = !info.ok ? info.warning : (missing.length ? "DeepL 返回中缺少 " + missing.length + " 个格式标记，相关局部样式未能自动恢复。" : info.warning);
        if (suspicious.length) {
            if (warningText) warningText += "；";
            warningText += "译文含有疑似缺字/替代字符（" + suspicious.join(", ") + "），请检查字体字形或译文编码。";
        }
        return {
            text: plain,
            ranges: ranges,
            missingTags: missing,
            formatWarning: warningText
        };
    }

    function buildTextStyleList(textLength, baseStream, translatedRanges) {
        var all = [], cursor = 0, i;
        translatedRanges.sort(function (a, b) { return a.from - b.from; });
        for (i = 0; i < translatedRanges.length; i++) {
            var r = translatedRanges[i];
            var from = Math.max(0, Math.min(textLength, r.from));
            var to = Math.max(0, Math.min(textLength, r.to));
            if (to <= from || from < cursor) continue;
            if (from > cursor) all.push({ from: cursor, to: from, stream: baseStream });
            all.push({ from: from, to: to, stream: r.stream });
            cursor = to;
        }
        if (cursor < textLength) all.push({ from: cursor, to: textLength, stream: baseStream });
        if (all.length < 1 && textLength > 0) all.push({ from: 0, to: textLength, stream: baseStream });
        var list = new ActionList();
        for (i = 0; i < all.length; i++) {
            var rangeDesc = new ActionDescriptor();
            rangeDesc.putInteger(stringIDToTypeID("from"), all[i].from);
            rangeDesc.putInteger(stringIDToTypeID("to"), all[i].to);
            var styleDesc = new ActionDescriptor();
            styleDesc.fromStream(all[i].stream);
            rangeDesc.putObject(stringIDToTypeID("textStyle"), stringIDToTypeID("textStyle"), styleDesc);
            list.putObject(stringIDToTypeID("textStyleRange"), rangeDesc);
        }
        return list;
    }

    function applyTranslatedTextKey(sourceLayer, targetLayer, translated, info) {
        var sourceTextKey = getLayerTextKey(sourceLayer);
        var cloned = cloneActionDescriptor(sourceTextKey);
        cloned.putString(stringIDToTypeID("textKey"), translated.text);
        if (!info || !info.ok || !info.baseStream) throw new Error("原始字符样式不可用。");
        cloned.putList(stringIDToTypeID("textStyleRange"), buildTextStyleList(translated.text.length, info.baseStream, translated.ranges || []));

        // Use the original first paragraph style for the translated copy. Multiple paragraph-style runs are reported for manual review.
        if (info.paragraphStream) {
            var pList = new ActionList();
            var pRange = new ActionDescriptor();
            pRange.putInteger(stringIDToTypeID("from"), 0);
            pRange.putInteger(stringIDToTypeID("to"), Math.max(1, translated.text.length));
            var pStyle = new ActionDescriptor();
            pStyle.fromStream(info.paragraphStream);
            pRange.putObject(stringIDToTypeID("paragraphStyle"), stringIDToTypeID("paragraphStyle"), pStyle);
            pList.putObject(stringIDToTypeID("paragraphStyleRange"), pRange);
            cloned.putList(stringIDToTypeID("paragraphStyleRange"), pList);
        }

        var setDesc = new ActionDescriptor();
        var targetRef = new ActionReference();
        targetRef.putIdentifier(stringIDToTypeID("layer"), Number(targetLayer.id));
        setDesc.putReference(stringIDToTypeID("null"), targetRef);
        setDesc.putObject(stringIDToTypeID("to"), stringIDToTypeID("textLayer"), cloned);
        executeAction(stringIDToTypeID("set"), setDesc, DialogModes.NO);
        return true;
    }

    function captureLayerBoundsPx(layer) {
        var b = null;
        try { b = layer.boundsNoEffects; } catch (eNoEffects) {}
        if (!b) {
            try { b = layer.bounds; } catch (eBounds) {}
        }
        if (!b || b.length < 4) return null;
        try {
            return {
                left: b[0].as("px"),
                top: b[1].as("px"),
                right: b[2].as("px"),
                bottom: b[3].as("px")
            };
        } catch (eConvertBounds) {
            return null;
        }
    }

    function captureTextLayout(layer, doc) {
        var ti = layer.textItem;
        var result = {
            wasParagraph: false,
            widthPx: null,
            heightPx: null,
            position: null,
            bounds: null,
            baseSizePt: 12,
            widthReliable: false
        };
        try { result.wasParagraph = (ti.kind === TextType.PARAGRAPHTEXT); } catch (eKind) {}
        try { result.position = [ti.position[0].as("px"), ti.position[1].as("px")]; } catch (ePos) {}
        try { result.baseSizePt = ti.size.as("pt"); } catch (eSize) { try { result.baseSizePt = Number(ti.size); } catch (eSize2) {} }
        if (!result.baseSizePt || isNaN(result.baseSizePt) || result.baseSizePt <= 0) result.baseSizePt = 12;

        if (result.wasParagraph) {
            // Paragraph text already owns a real frame. Keep its width and origin exactly as authored.
            try { result.widthPx = frameWidth(layer,doc); } catch (eWidth) {}
            try { result.heightPx = ti.height.as("px"); } catch (eHeight) {}
            result.widthReliable = (result.widthPx !== null && !isNaN(result.widthPx) && result.widthPx > 1);
        } else {
            result.bounds=captureLayerBoundsPx(layer);
        }
        return result;
    }

    function artboardInfoForLayer(layer, doc) {
        var parent = layer.parent;
        while (parent && parent.typename !== "Document") {
            if (parent.typename === "LayerSet") {
                try {
                    var ref = new ActionReference();
                    ref.putProperty(stringIDToTypeID("property"), stringIDToTypeID("artboardEnabled"));
                    ref.putIdentifier(stringIDToTypeID("layer"), Number(parent.id));
                    var d = executeActionGet(ref);
                    if (d.hasKey(stringIDToTypeID("artboardEnabled")) && d.getBoolean(stringIDToTypeID("artboardEnabled"))) {
                        var rectRef = new ActionReference();
                        rectRef.putProperty(stringIDToTypeID("property"), stringIDToTypeID("artboard"));
                        rectRef.putIdentifier(stringIDToTypeID("layer"), Number(parent.id));
                        var rd = executeActionGet(rectRef).getObjectValue(stringIDToTypeID("artboard")).getObjectValue(stringIDToTypeID("artboardRect"));
                        return {
                            name: parent.name,
                            left: rd.getDouble(stringIDToTypeID("left")),
                            top: rd.getDouble(stringIDToTypeID("top")),
                            right: rd.getDouble(stringIDToTypeID("right")),
                            bottom: rd.getDouble(stringIDToTypeID("bottom"))
                        };
                    }
                } catch (eArtboard) {}
            }
            try { parent = parent.parent; } catch (eParent) { break; }
        }
        return { name: "文档画布", left: 0, top: 0, right: doc.width.as("px"), bottom: doc.height.as("px") };
    }

    function checkLayerOverflow(layer, doc, lang, baseName) {
        try {
            var left, top, right, bottom;
                var b = layer.bounds;
                left = b[0].as("px"); top = b[1].as("px"); right = b[2].as("px"); bottom = b[3].as("px");
            var area = artboardInfoForLayer(layer, doc);
            var over = [];
            if (left < area.left - 1) over.push("左侧 " + Math.ceil(area.left - left) + " px");
            if (top < area.top - 1) over.push("上侧 " + Math.ceil(area.top - top) + " px");
            if (right > area.right + 1) over.push("右侧 " + Math.ceil(right - area.right) + " px");
            if (bottom > area.bottom + 1) over.push("下侧 " + Math.ceil(bottom - area.bottom) + " px");
            if (over.length) return "[" + lang + "] " + baseName + "（画板/区域：" + area.name + "）超出：" + over.join("、");
            return "";
        } catch (e) {
            return "[" + lang + "] " + baseName + "：无法自动读取边界，请人工检查是否超出画板。";
        }
    }

function sameParent(l,src){
    return l.parent.typename==src.parent.typename && l.parent.id==src.parent.id;
}
function placeBeside(l,src){
    if(!sameParent(l,src))l.move(src,ElementPlacement.PLACEBEFORE);
    if(!sameParent(l,src))throw Error("无法还原原图层所在组");
}
function prepareFrame(l,src,layout,doc){
    placeBeside(l,src);
    if(layout.wasParagraph||!autoFrame(src))return src;
    // Never render the long translation as a center-anchored point layer.
    // A point layer can expand the PS artboard workspace before it gets boxed.
    var vis=l.visible;
    try{
        l.visible=true;doc.activeLayer=l;
        var s=stringIDToTypeID,set=new ActionDescriptor(),ref=new ActionReference();
        ref.putIdentifier(s("layer"),Number(l.id));
        set.putReference(s("null"),ref);
        set.putObject(s("to"),s("textLayer"),getLayerTextKey(src));
        executeAction(s("set"),set,DialogModes.NO);
        var t=l.textItem;
        if(t.kind!=TextType.PARAGRAPHTEXT)t.kind=TextType.PARAGRAPHTEXT;
        t.width=px(ink(src).w/scaleOf(l,doc).x);
        return l;
    }finally{l.visible=vis;}
}
function verifyPlacement(l,src,doc){
    if(!sameParent(l,src))throw Error("译文脱离原画板，已回滚");
    if(!smart&&src.textItem.kind==TextType.POINTTEXT)return;
    if((src.textItem.kind==TextType.PARAGRAPHTEXT||autoFrame(src))!=(l.textItem.kind==TextType.PARAGRAPHTEXT))throw Error("文本类型不匹配，已回滚");
    var area=artboardInfoForLayer(src,doc),r=ink(l);
    if(r.left<area.left||r.right>area.right||r.top<area.top||r.bottom>area.bottom)
        throw Error("最终文字超出画板，已回滚");
}
function autoFrame(src){
    if(!smart||src.textItem.kind!=TextType.POINTTEXT)return false;
    var words=String(src.textItem.contents).match(/[A-Za-z0-9\u00C0-\u024F]+(?:['\u2019\u2010\u2011-][A-Za-z0-9\u00C0-\u024F]+)*/g);
    return words&&words.length>=5?true:false;
}
function fitShortPoint(l,src,doc){
    var area=artboardInfoForLayer(src,doc),vis=l.visible,note="";
    try{
        l.visible=true;doc.activeLayer=l;
        if(l.textItem.kind!=TextType.POINTTEXT)l.textItem.kind=TextType.POINTTEXT;
        placeBeside(l,src);
        var b=ink(l),ratio=Math.min(1,(area.right-area.left-2)/b.w,(area.bottom-area.top-2)/b.h);
        if(ratio<1){
            l.resize(99*ratio,99*ratio,AnchorPosition.MIDDLECENTER);
            note="短文本保留点文本，缩至 "+Math.round(99*ratio)+"%";b=ink(l);
        }
        var x=Math.max(area.left+1,Math.min(b.left,area.right-b.w-1));
        var y=Math.max(area.top+1,Math.min(b.top,area.bottom-b.h-1));
        if(x!=b.left||y!=b.top)l.translate(px(x-b.left),px(y-b.top));
        return note;
    }finally{l.visible=vis;}
}


var smart=true, pending=null, px=function(x){return UnitValue(x,"px");};
function joinLines(x){return x.replace(/\r\n?/g,"\n").replace(/([^\n])\n(?=[^\n])/g,"$1 ");}
function scaleOf(layer,doc){
    var s=stringIDToTypeID,k=getLayerTextKey(layer),x=1,y=1;
    if(k.hasKey(s("transform"))){
        var m=k.getObjectValue(s("transform"));
        if(Math.abs(m.getDouble(s("xy")))+Math.abs(m.getDouble(s("yx")))>0.001)throw Error("旋转或倾斜文字请单独排版");
        x=m.getDouble(s("xx"));y=m.getDouble(s("yy"));
    }
    if(x<=0||y<=0)throw Error("镜像文字请单独排版");
    return {x:x*doc.resolution/72,y:y*doc.resolution/72};
}
function frameWidth(layer,doc){
    var s=stringIDToTypeID,b=getLayerTextKey(layer).getList(s("textShape")).getObjectValue(0).getObjectValue(s("bounds"));
    return (b.getDouble(s("right"))-b.getDouble(s("left")))*scaleOf(layer,doc).x;
}
function ink(l){
    var b=captureLayerBoundsPx(l);
    if(!b||!(b.right>b.left&&b.bottom>b.top))throw Error("无法测量完整文字，已取消");
    b.w=b.right-b.left;b.h=b.bottom-b.top;return b;
}
function adaptTranslatedLayout(l,src,a,text,doc){
    if(!a.wasParagraph&&!autoFrame(src))return smart?fitShortPoint(l,src,doc):"";
    var t=l.textItem,box=artboardInfoForLayer(src,doc),b=ink(src),w=a.wasParagraph?a.widthPx:b.w,
        W=box.right-box.left-2,H=box.bottom-box.top-2;
    if(!(w>0&&W>0&&H>0)||t.direction==Direction.VERTICAL)throw Error("仅支持水平、可测量的文字");
    var visible=l.visible;l.visible=true;doc.activeLayer=l;
    try{
        if(t.kind!=TextType.PARAGRAPHTEXT)t.kind=TextType.PARAGRAPHTEXT;
        var sc=scaleOf(l,doc),em=a.baseSizePt*doc.resolution/72;
        w=Math.min(W,Math.max(2,w));
        t.width=px(w/sc.x);
        var cumulative=1;for(var pass=0;pass<4;pass++){
        var tall= Math.min(28000, Math.max(4096, H*3, em*30));
        t.height=px(tall/sc.y);
        var full=ink(l);
        if(full.h>tall-Math.max(128,em*4))throw Error("文字过长，请拆分后重试");
        var height=Math.ceil(full.h+Math.max(8,em*0.55)),r;
        for(var i=0;i<6;i++){
            t.height=px(height/sc.y);r=ink(l);
            if(r.h>=full.h-0.5&&r.w>=full.w-0.5)break;
            height+=Math.ceil(em+8);
        }
        if(i==6)throw Error("文本框高度验证失败");
        var ratio=Math.min(1,W/Math.max(w,r.w),H/Math.max(height,r.h)),note="";
        if(ratio<1){
            if(pass<3)ratio=Math.sqrt(ratio);l.resize(ratio*99,ratio*99,AnchorPosition.TOPLEFT);r=ink(l);
            cumulative*=ratio*0.99;
            if(pass<3){sc=scaleOf(l,doc);t.width=px(w/sc.x);em*=ratio*0.99;continue;}
        }
        break;
        }
        if(cumulative<1){
            note="空间不足，等比缩至 "+Math.round(cumulative*100)+"%";
        }
        var left=Math.max(box.left+1,Math.min(b.left,box.right-1-Math.max(r.w,w*ratio))),
            top=Math.max(box.top+1,Math.min(b.top,box.bottom-1-Math.max(r.h,height*ratio)));
        l.translate(px(left-r.left),px(top-r.top));r=ink(l);
        if(r.left<box.left||r.right>box.right||r.top<box.top||r.bottom>box.bottom)throw Error("越界，已取消");
        return note;
    }finally{l.visible=visible;}
}


    function prepareItemForTranslation(item) {
        // Read style ranges first so the layout estimator can use the largest original font size.
        item.markup = buildTranslationMarkup(item);
        if (autoFrame(item.layer)) item.markup=joinLines(item.markup);
        item.layout = captureTextLayout(item.layer, app.activeDocument);
        if (item.richInfo && item.richInfo.maxSizePt > item.layout.baseSizePt) {
            item.layout.baseSizePt = item.richInfo.maxSizePt;
        }
    }

    function applyTranslationToVariant(sourceItem, targetLayer, translated, doc, lang, formatWarnings, overflowWarnings) {
        var frame=prepareFrame(targetLayer,sourceItem.layer,sourceItem.layout,doc);var formatFailure = "";
        try {
            applyTranslatedTextKey(frame, targetLayer, translated, sourceItem.richInfo);
            if (translated.formatWarning) formatFailure = translated.formatWarning;
        } catch (eRich) {
            try { targetLayer.textItem.contents = translated.text; } catch (eText) {throw eText;}
            formatFailure = "局部格式未能完整恢复：" + (eRich.message || eRich);
        }
        if (sourceItem.richInfo && sourceItem.richInfo.warning && sourceItem.richInfo.warning!=formatFailure) {
            if (formatFailure) formatFailure += "；";
            formatFailure += sourceItem.richInfo.warning;
        }
        if (formatFailure) formatWarnings.push("[" + lang + "] " + sourceItem.baseName + "：" + formatFailure);

        var layoutWarning = adaptTranslatedLayout(targetLayer, sourceItem.layer, sourceItem.layout, translated.text, doc);
        if (layoutWarning) formatWarnings.push("[" + lang + "] " + sourceItem.baseName + "：" + layoutWarning);
        var overflow = checkLayerOverflow(targetLayer, doc, lang, sourceItem.baseName);
        if (overflow) overflowWarnings.push(overflow);
    }

    function buildVariantMap(layers) {
        var map = {}, i, info, key;
        for (i = 0; i < layers.length; i++) {
            info = parseTag(layers[i].name);
            if (info) {
                key = info.id + "_" + info.lang;
                map[key] = layers[i];
            }
        }
        return map;
    }

    function switchLanguage(doc, lang) {
        var layers = getTextLayers(doc);
        var groups = {};
        var i, info, idKey, targetLayerCount = 0, fallbackCount = 0, renamed = 0, colorFailures = 0, changed = 0;

        // 先按内部管理编号整理各语言版本。若某个编号尚无目标语言版本，则保留其英语源层作为回退。
        for (i = 0; i < layers.length; i++) {
            info = parseTag(layers[i].name);
            if (info) {
                idKey = String(info.id);
                if (!groups[idKey]) groups[idKey] = {};
                groups[idKey][info.lang] = layers[i];
                if (info.lang === lang) targetLayerCount++;
            }
        }
        if (targetLayerCount < 1) throw new Error("当前 PSD 中还没有生成 " + LANG_NAMES[lang] + "（" + lang + "）语言图层。请先翻译至少一个英文源文字图层。");

        for (idKey in groups) {
            if (groups.hasOwnProperty(idKey) && !groups[idKey][lang] && groups[idKey].EN) fallbackCount++;
        }

        for (i = 0; i < layers.length; i++) {
            info = parseTag(layers[i].name);
            if (info) {
                try {
                    var expectedName = makeTag(info.id, info.lang, info.vis, info.baseName);
                    if (layers[i].name !== expectedName) {
                        layers[i].name = expectedName;
                        renamed++;
                    }
                } catch (renameError) {}

                try {
                    setLayerLabelColor(layers[i], info.lang);
                } catch (colorError) {
                    colorFailures++;
                }

                try {
                    var group = groups[String(info.id)];
                    var displayLang = (group && group[lang]) ? lang : "EN";
                    layers[i].visible = (info.lang === displayLang && info.vis === "V");
                    changed++;
                } catch (visibilityError) {}
            }
        }
        return { changed: changed, available: targetLayerCount, renamed: renamed, colorFailures: colorFailures, fallbackCount: fallbackCount };
    }

    function translateDocument(doc, targets, key, progressCallback, onlySelected, selectedLayers) {
        var scan = scanDoc(doc);
        var items = [];
        var selectedMap = {};
        var selectedCount = selectedLayers ? selectedLayers.length : 0;
        var skippedSelected = 0;
        var i, t, chunks, chunk, translated = {}, j;
        var texts = [];

        if (onlySelected) {
            if (!selectedLayers || selectedLayers.length < 1) {
                throw new Error("没有检测到选中的原生文字图层。\n\n请在图层面板选中英文文字图层。");
            }
            for (i = 0; i < selectedLayers.length; i++) {
                try { selectedMap[String(selectedLayers[i].id)] = true; } catch (e) {}
            }
            for (i = 0; i < scan.originals.length; i++) {
                try {
                    if (selectedMap[String(scan.originals[i].layer.id)]) {
                        if (String(scan.originals[i].source).replace(/[\s\u00A0]/g, "") !== "") items.push(scan.originals[i]);
                    }
                } catch (selectedMatchError) {}
            }
            skippedSelected = selectedCount - items.length;
            if (items.length < 1) {
                throw new Error("你选中了 " + selectedCount + " 个文字图层，但没有找到可作为英语源文本的图层。\n\n请选中未翻译的英语源文字图层，或名称以 [EN]_ 开头的英语源图层。");
            }
        } else {
            for (i = 0; i < scan.originals.length; i++) {
                if (String(scan.originals[i].source).replace(/[\s\u00A0]/g, "") !== "") items.push(scan.originals[i]);
            }
        }

        if (items.length < 1) throw new Error("没有找到非空的英语文字图层。");

        // Capture original rich-text descriptors and geometry before translation. Each source remains untouched.
        for (i = 0; i < items.length; i++) {
            prepareItemForTranslation(items[i]);
            texts.push(items[i].markup);
        }

        return {items:items,texts:texts,scan:scan};}
function commit(doc,targets,onlySelected,data,translated){var items=data.items,scan=data.scan,selectedCount=items.length,skippedSelected=0,i,t,target;
var nextId = scan.maxId;
        for (i = 0; i < items.length; i++) {
            if (!items[i].id) {
                nextId++;
                items[i].id = pad(nextId, 6);
                items[i].layer.name = makeTag(items[i].id, "EN", items[i].vis, items[i].baseName);
            }
        }

        var currentLayers = getTextLayers(doc);
        var variantMap = buildVariantMap(currentLayers);
        var created = 0, updated = 0, colorFailures = 0;
        var formatWarnings = [], overflowWarnings = [];
        for (t = 0; t < targets.length; t++) {
            target = targets[t];
            for (i = 0; i < items.length; i++) {
                var mapKey = items[i].id + "_" + target;
                var existing = variantMap[mapKey];
                var targetLayer = null;
                if (existing) {
                    targetLayer = existing;
                    if (!onlySelected) existing.visible = false;
                    updated++;
                } else {
                    var duplicateLayer = items[i].layer.duplicate(items[i].layer, ElementPlacement.PLACEBEFORE);
                    duplicateLayer.name = makeTag(items[i].id, target, items[i].vis, items[i].baseName);
                    duplicateLayer.visible = false;
                    variantMap[mapKey] = duplicateLayer;
                    targetLayer = duplicateLayer;
                    created++;
                }
                try {
                    applyTranslationToVariant(items[i], targetLayer, translated[target][i], doc, target, formatWarnings, overflowWarnings);
                } catch (applyErr) {
                    throw Error(items[i].baseName+" · "+applyErr.message);
                }
                try { setLayerLabelColor(targetLayer, target); } catch (targetColorError) { colorFailures++; }
            }
        }

        var switchResult = { colorFailures: 0, renamed: 0 };
        if (onlySelected) {
            for (i = 0; i < items.length; i++) {
                try { setLayerLabelColor(items[i].layer, "EN"); } catch (sourceColorError) { colorFailures++; }
            }
        } else {
            switchResult = switchLanguage(doc, "EN");
            colorFailures += switchResult.colorFailures;
        }

        for(t=0;t<targets.length;t++)for(i=0;i<items.length;i++)verifyPlacement(variantMap[items[i].id+"_"+targets[t]],items[i].layer,doc);
        return {
            sourceCount: items.length,
            selectedCount: selectedCount,
            skippedSelected: skippedSelected,
            created: created,
            updated: updated,
            colorFailures: colorFailures,
            renamed: switchResult.renamed,
            
            onlySelected: !!onlySelected,
            formatWarnings: formatWarnings,
            overflowWarnings: overflowWarnings
        };
    }
function run(op,value,scope,fit){
    var doc=getActiveDoc(),i,j,l,it,data,list,arr,langs,results={},s;
    if(op=="scan"){
        s=scanDoc(doc);return "文字 "+s.allTextLayers+" 层 · 英文源 "+s.originals.length+" 层 · 选中 "+getSelectedTextLayers(doc).length+" 层";
    }
    if(op=="prepare"){
        smart=fit;pending=null;
        data=translateDocument(doc,[],null,null,scope,scope?getSelectedTextLayers(doc):[]);
        data.scope=scope;data.doc=doc.id;data.state=doc.activeHistoryState;pending=data;
        arr=[];for(i=0;i<data.texts.length;i++)arr.push(encodeURIComponent(data.texts[i]));
        return arr.join("|");
    }
    if(op=="apply"){
        data=pending;pending=null;
        if(!data||doc.id!=data.doc||doc.activeHistoryState!=data.state)throw Error("文档发生变化，请重新翻译");
        arr=value.split(";");langs=[];
        for(i=0;i<arr.length;i++){
            list=arr[i].split("|");var lang=list.shift();
            if(!LANG_NAMES[lang]||lang=="EN"||list.length!=data.items.length)throw Error("译文数量不符");
            langs.push(lang);results[lang]=[];
            for(j=0;j<list.length;j++){
                it=data.items[j];
                if(it.layer.textItem.contents!=it.source)throw Error("原文已变化");
                var tr=parseTranslatedMarkup(decodeURIComponent(list[j]),it);
                if(!/\S/.test(tr.text))throw Error("收到空译文");
                results[lang].push(tr);
            }
        }
    }
    var prev=doc.activeHistoryState;
    try{
        if(op=="apply"){
            s=commit(doc,langs,data.scope,data,results);
            return "新建 "+s.created+" 层 · 更新 "+s.updated+" 层"+(data.scope?"":" · 已切回英文")+"\n"+s.formatWarnings.concat(s.overflowWarnings).join("\n");
        }
        if(op=="switch"&&LANG_NAMES[value]){
            s=switchLanguage(doc,value);return LANG_NAMES[value]+" "+s.available+" 层 · 英文回退 "+s.fallbackCount+" 层";
        }
        if(op=="fit"){
            list=getSelectedTextLayers(doc);if(!list.length)throw Error("请选中原生文字图层");
            smart=true;arr=[];
            for(i=0;i<list.length;i++){
                l=list[i];var a=captureTextLayout(l,doc),copy=l.duplicate(l,ElementPlacement.PLACEBEFORE);
                if(autoFrame(l)&&/[\r\n]/.test(l.textItem.contents)){
                    it={layer:l,source:l.textItem.contents};prepareItemForTranslation(it);
                    var merged=parseTranslatedMarkup(it.markup,it);
                    var frame=prepareFrame(copy,l,a,doc);if(it.richInfo.ok)applyTranslatedTextKey(frame,copy,merged,it.richInfo);
                    else copy.textItem.contents=merged.text;
                }
                var msg=adaptTranslatedLayout(copy,l,a,copy.textItem.contents,doc);
                verifyPlacement(copy,l,doc);copy.name="排版副本 · "+l.name;l.visible=false;
                if(msg)arr.push(msg);
            }
            return "已生成 "+list.length+" 个副本，原层已隐藏。\n"+arr.join("\n");
        }
        throw Error("未知指令");
    }catch(e){doc.activeHistoryState=prev;throw e;}
}
return function(op,value,scope,fit){
    var old=app.preferences.rulerUnits;
    try{app.preferences.rulerUnits=Units.PIXELS;return "OK"+run(op,value,scope,fit);}
    catch(e){return "ERR"+e.message+" ("+e.line+")";}
    finally{app.preferences.rulerUnits=old;}
};


})();