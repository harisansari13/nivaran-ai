"""Deterministic MR / HI / EN / Hinglish keyword + embedding fallback classifier.

Invoked automatically whenever Gemini fails, times out, hits 429, returns malformed JSON,
or runs in offline/mock mode so zero citizen complaints are ever dropped or silently auto-closed.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from app.utils import (
    NANDED_TALUKA_COORDS,
    cosine_similarity,
    deterministic_embed_text,
    mask_pii,
)

MULTILINGUAL_HINTS: Dict[str, List[str]] = {
    "C001": ["pothole", "potholes", "road", "damaged road", "asphalt", "rasta", "khadde", "sadak", "gaddhe", "रस्ता", "खड्डे", "सड़क", "गड्ढे"],
    "C002": ["footpath", "sidewalk", "pavement", "पदपथ", "फुटपाथ"],
    "C003": ["pipeline", "leakage", "burst", "pipe", "leak", "paani beh", "पाईपलाईन", "गळती", "फुटली", "पाइपलाइन", "लीकेज"],
    "C004": ["water supply", "no water", "irregular water", "low pressure", "drinking water", "tap", "paani", "pani", "nal", "tanker", "पाणी", "पाण्याचा", "पाणीपुरवठा", "पुरवठा", "नळ", "टँकर", "पानी", "नल", "जल"],
    "C005": ["dirty water", "water quality", "contaminated", "foul smell", "muddy water", "ganda paani", "gadhul", "गढूळ", "दुर्गंधी", "अशुद्ध पाणी", "गंदा पानी", "दूषित"],
    "C006": ["garbage", "waste collection", "trash", "dustbin", "kachra", "ghanta gadi", "कचरा", "स्वच्छता", "गाडी", "कूड़ा", "कचरा गाड़ी"],
    "C007": ["open dumping", "litter", "dumping", "kachra dher", "कचरा ढीग", "गंदगी"],
    "C008": ["drain", "drainage", "sewage", "gutter", "blocked drain", "waterlogging", "nala", "nalli", "गटार", "नाली", "तुंब", "सीवेज"],
    "C009": ["streetlight", "street light", "lamp", "dark", "band hai", "light nahi", "पथदिवे", "दिवा", "स्ट्रीट लाइट"],
    "C010": ["exposed wire", "electrical hazard", "live wire", "current", "short circuit", "spark", "transformer", "वीज", "तार", "शॉक", "बिजली"],
    "C011": ["hospital", "phc", "clinic", "health centre", "doctor", "medicine", "dawakhana", "दवाखाना", "डॉक्टर", "औषध", "अस्पताल", "दवाई"],
    "C012": ["sanitation condition", "mosquito", "dengue", "malaria", "fogging", "डास", "डेंग्यू", "मच्छर", "डेंगू"],
    "C013": ["certificate", "income certificate", "caste certificate", "record service", "tahsildar", "दाखला", "प्रमाणपत्र", "तहसील"],
    "C014": ["7/12", "satbara", "mutation", "land record", "ferfar", "सातबारा", "फेरफार", "जमीन"],
    "C015": ["gram panchayat", "panchayat", "gramsevak", "sarpanch", "ग्रामपंचायत", "ग्रामसेवक"],
    "C016": ["park", "garden", "municipal", "public space", "उद्यान", "बगीचा", "नगरपालिका"],
    "C017": ["domestic violence", "women safety", "harassment", "abuse", "dowry", "stalking", "mahila", "beating", "घरगुती हिंसाचार", "छळ", "मारहाण", "महिला", "घरेलू हिंसा", "प्रताड़ना"],
    "C018": ["child", "child safety", "minor", "child labour", "bal kamgar", "बालकामगार", "बाल सुरक्षा", "नाबालिग"],
    "C019": ["welfare", "pension", "scheme", "scholarship", "yojana", "निवृत्तीवेतन", "शिष्यवृत्ती", "योजना", "छात्रवृत्ति"],
    "C020": ["school", "classroom", "teacher", "toilet", "shaala", "शाळा", "शिक्षण", "स्कूल"],
    "C021": ["bus", "bus stop", "msrtc", "st bus", "transport", "बस", "एसटी", "बस स्थानक"],
    "C022": ["agriculture", "crop", "seeds", "fertilizer", "kisan", "sheti", "शेतकरी", "पीक", "कृषी", "किसान"],
    "C023": ["canal", "irrigation", "dam", "kalwa", "nahar", "कालवा", "सिंचन", "नहर", "सिंचाई"],
    "C024": ["veterinary", "cattle", "livestock", "animal", "पशुवैद्यकीय", "जनावर", "पशु"],
    "C025": ["ration", "pds", "grain", "kerosene", "rashan", "रेशन", "धान्य", "राशन"],
    "C026": ["threat", "public safety", "assault", "weapon", "bribe", "police", "extortion", "धमकी", "पोलीस", "लाच", "पुलिस", "खतरा"],
    "C027": ["flood", "storm", "fallen tree", "cyclone", "heavy rain", "pur", "वादळ", "पूर", "झाड पडले", "बाढ़", "पेड़ गिरा"],
    "C028": ["wrong department", "misrouted", "चुकीचा विभाग", "गलत विभाग"],
    "C029": ["repeated", "unresolved", "pending months", "ignored again", "पुन्हा", "प्रलंबित", "बार बार"],
    "C030": ["confidential medical", "medical privacy", "hiv", "mental health", "clinic privacy", "गोपनीय वैद्यकीय"],
}

MARATHI_CUES = {
    "आहे", "नाही", "येथे", "मध्ये", "पासून", "तात्काळ", "तक्रार", "पाणी", "रस्ता", "कृपया", "झाले", "करण्यात", "दिवसांपासून", "मदत"
}
HINDI_CUES = {
    "है", "नहीं", "में", "से", "कृपया", "शिकायत", "तुरंत", "पानी", "सड़क", "हैं", "करें", "को", "मदद"
}
HINGLISH_CUES = {
    "hai", "nahi", "nhi", "me", "mein", "se", "band", "kharab", "aa raha", "krdo", "karo", "yaar", "din", "raat", "paani", "pani", "bijli", "sadak", "rasta", "kachra"
}

_DEVANAGARI_DIGITS_MAP = str.maketrans("०१२३४५६७८९", "0123456789")

# Comprehensive MR / HI / EN / Hinglish sensitive-case cues (single source of truth).
# Used by policy_gate_node alongside Category Master `sensitive` flags and AI uncertainty.
SENSITIVE_TEXT_KEYWORDS: Tuple[str, ...] = (
    # English
    "domestic violence", "women safety", "harassment", "harass", "sexual", "rape",
    "molest", "stalking", "dowry", "child abuse", "child safety", "child labour",
    "minor girl", "minor boy", "death threat", "threat", "assault", "attacked",
    "weapon", "knife", "gun", "extortion", "blackmail", "bribe", "corruption",
    "suicide", "self-harm", "mental health", "hiv", "medical privacy", "confidential medical",
    "caste abuse", "atrocity", "beating my wife", "beating me", "unsafe for women",
    # Marathi (Devanagari)
    "घरगुती हिंसाचार", "छळ", "मारहाण", "महिला सुरक्षा", "अत्याचार", "विनयभंग",
    "बलात्कार", "धमकी", "लाच", "भ्रष्टाचार", "बालकामगार", "बाल सुरक्षा",
    "आत्महत्या", "मारण्याची", "जीवे मारण्याची", "गोपनीय वैद्यकीय", "लैंगिक",
    "जातीय", "खंडणी", "ब्लॅकमेल", "शोषण",
    # Hindi (Devanagari)
    "घरेलू हिंसा", "प्रताड़ना", "छेड़छाड़", "बलात्कार", "यौन", "शोषण",
    "धमकी", "जान से मारने", "रिश्वत", "भ्रष्टाचार", "दहेज", "नाबालिग",
    "बाल श्रम", "आत्महत्या", "गोपनीय चिकित्सा", "जातिगत", "रंगदारी", "ब्लैकमेल",
    "मारपीट", "महिला सुरक्षित नहीं",
    # Hinglish / Romanized MR & HI
    "gharelu hinsa", "gharguti hinsa", "chede", "chedchad", "cherkhani", "balatkar",
    "rishwat", "laach", "dhamki", "marne ki", "maarpeet", "marhan", "gunda",
    "atmahatya", "youn", "shoshan", "dahej", "bal kamgar", "chhal", "atyachar",
)


def detect_sensitive_content(text: str) -> Tuple[bool, List[str]]:
    """Detect sensitive civic/safety cues in EN, MR, HI, Hinglish, or mixed text."""
    lowered = (text or "").strip().lower()
    if not lowered:
        return False, []
    matched: List[str] = []
    for kw in SENSITIVE_TEXT_KEYWORDS:
        if kw.isascii():
            # Exact word boundaries for short terms (e.g. "hiv" never matches "Shivaji");
            # allow suffixes on longer roots (e.g. "harass" matches "harassed").
            pattern = (
                rf"\b{re.escape(kw)}\b"
                if len(kw) <= 5
                else rf"\b{re.escape(kw)}"
            )
            if re.search(pattern, lowered):
                matched.append(kw)
        elif kw in lowered:
            matched.append(kw)
        if len(matched) >= 4:
            break
    return bool(matched), matched


def normalize_devanagari_digits(text: str) -> str:
    """Convert Devanagari numerals (०-९) to ASCII digits (0-9) for reliable numeric parsing."""
    return (text or "").translate(_DEVANAGARI_DIGITS_MAP)


def detect_language(text: str, hint: str = "auto") -> str:
    """Detect mr, hi, or en from script, Devanagari cues, and Hinglish lexical cues."""
    h = (hint or "auto").strip().lower()
    if h in {"mr", "hi", "en"}:
        return h
    has_devanagari = bool(re.search(r"[\u0900-\u097F]", text or ""))
    if has_devanagari:
        tokens = set(re.findall(r"[\u0900-\u097F]+", text or ""))
        return "mr" if len(tokens & MARATHI_CUES) >= len(tokens & HINDI_CUES) else "hi"

    latin_tokens = set(re.findall(r"[a-zA-Z]+", (text or "").lower()))
    if len(latin_tokens & HINGLISH_CUES) >= 2:
        return "hi"
    return "en"


def extract_location_hints(text: str) -> Tuple[str, str]:
    """Extract broad Nanded taluka and locality hints from complaint text."""
    lowered = (text or "").lower()
    devanagari_talukas = {
        "नांदेड": "Nanded",
        "अर्धापूर": "Ardhapur",
        "मुदखेड": "Mudkhed",
        "भोकर": "Bhokar",
        "उमरी": "Umri",
        "लोहा": "Loha",
        "कंधार": "Kandhar",
        "मुखेड": "Mukhed",
        "देगलूर": "Degloor",
        "बिलोली": "Biloli",
        "धर्माबाद": "Dharmabad",
        "नायगाव": "Naigaon",
        "हादगाव": "Hadgaon",
        "हिमायतनगर": "Himayatnagar",
        "किनवट": "Kinwat",
        "माहूर": "Mahoor",
    }
    detected_taluka = ""
    for taluka in NANDED_TALUKA_COORDS.keys():
        if taluka.lower() in lowered:
            detected_taluka = taluka
            break
    if not detected_taluka:
        for dev_name, eng_name in devanagari_talukas.items():
            if dev_name in (text or ""):
                detected_taluka = eng_name
                break

    known_localities = [
        "Vazirabad", "Shivaji Nagar", "Cidco", "Taroda Naka", "Itwara", "Hingoli Gate",
        "Mukhed Main Bazaar", "Degloor Bus Stand", "Kinwat Town", "Hadgaon Market",
        "Bhokar Station", "Biloli Fort Area", "Loha Bypass", "Kandhar Ward 4",
        "Umri Railway Gate", "Dharmabad Market", "Mudkhed Junction", "Naigaon Bazaar",
        "Ardhapur Main Road", "Shahapur", "Islapur", "Tamsa", "Kundalwadi",
    ]
    devanagari_localities = {
        "शिवाजी नगर": "Shivaji Nagar",
        "वजिराबाद": "Vazirabad",
        "सिडको": "Cidco",
        "इतवारा": "Itwara",
        "तरोडा नाका": "Taroda Naka",
    }
    detected_locality = ""
    for loc in known_localities:
        if loc.lower() in lowered:
            detected_locality = loc
            break
    if not detected_locality:
        for dev_loc, eng_loc in devanagari_localities.items():
            if dev_loc in (text or ""):
                detected_locality = eng_loc
                break

    if not detected_locality:
        m = re.search(
            r"(?:at|near|in|येथे|मध्ये|परिसरात|में|के पास)\s+([A-Za-z\u0900-\u097F][A-Za-z0-9\u0900-\u097F\s-]{2,28})",
            text or "",
            re.IGNORECASE,
        )
        if m:
            candidate = m.group(1).strip(" .,")
            if candidate.lower() != detected_taluka.lower():
                detected_locality = candidate[:48]

    return detected_taluka, detected_locality


def infer_sentiment_and_urgency(text: str, default_priority: str) -> Tuple[str, str]:
    lowered = (text or "").lower()
    distressed = [
        "urgent", "emergency", "danger", "threat", "violence", "bribe", "child",
        "contaminat", "तात्काळ", "धोका", "हिंसाचार", "मदत", "तुरंत", "खतरा",
    ]
    frustrated = [
        "days", "weeks", "again", "ignored", "no response", "pending",
        "बंद", "दिवसांपासून", "खड्डे", "दिन से", "परेशान",
    ]
    default_clean = str(default_priority or "Medium").strip().title()
    if default_clean not in {"Low", "Medium", "High", "Critical"}:
        default_clean = "Medium"
    if any(w in lowered for w in distressed):
        return "Distressed", "Critical" if default_clean == "Critical" else "High"
    if any(w in lowered for w in frustrated):
        return "Frustrated", default_clean
    return "Concerned", default_clean


def build_confirmation_prompt(
    lang: str, category: str, subcategory: str, taluka: str, locality: str, missing: List[str]
) -> str:
    loc_str = f"{locality or 'Unspecified Locality'}, {taluka or 'Nanded (Taluka unconfirmed)'}"
    if lang == "mr":
        miss = f" फॉलो-अप प्रश्न: {'; '.join(missing)}" if missing else ""
        return f"कृपया खात्री करा: श्रेणी '{category} - {subcategory}', ठिकाण '{loc_str}'.{miss}"
    if lang == "hi":
        miss = f" अनुवर्ती प्रश्न: {'; '.join(missing)}" if missing else ""
        return f"कृपया पुष्टि करें: श्रेणी '{category} - {subcategory}', स्थान '{loc_str}'.{miss}"
    miss = f" Follow-up needed: {'; '.join(missing)}" if missing else ""
    return f"Please confirm before creating ticket: '{category} - {subcategory}' at '{loc_str}'.{miss}"


def classify_with_keyword_fallback(
    complaint_text: str,
    categories: List[Dict[str, Any]],
    language_hint: str = "auto",
    llm_fallback_reason: str = "",
) -> Dict[str, Any]:
    """Deterministic MR/HI/EN/Hinglish classifier assigning safe category, dept, priority & REVIEW_REQUIRED."""
    text_clean = (complaint_text or "").strip()
    detected_lang = detect_language(text_clean, language_hint)
    normalized_for_match = normalize_devanagari_digits(text_clean)
    lowered = normalized_for_match.lower()
    text_vec = deterministic_embed_text(normalized_for_match)

    best_cat = categories[0]
    best_score = -1.0
    for cat in categories:
        hints = MULTILINGUAL_HINTS.get(cat["category_id"], [])
        kw_hits = sum(1 for h in hints if h in lowered)
        cat_vec = deterministic_embed_text(
            f"{cat['category']} {cat.get('subcategory', '')} {' '.join(hints[:4])}"
        )
        sem_sim = cosine_similarity(text_vec, cat_vec)
        score = kw_hits * 0.45 + max(0.0, sem_sim)
        if score > best_score:
            best_score = score
            best_cat = cat

    taluka, locality = extract_location_hints(normalized_for_match)
    missing_details: List[str] = []
    if not taluka:
        taluka = "Nanded"
        missing_details.append("Which Taluka in Nanded district is affected (defaulted to Nanded)?")
    if not locality:
        locality = "Unspecified Locality"
        missing_details.append("Please specify the broad locality, village, or ward name.")
    if len(text_clean) < 20:
        missing_details.append("Please describe how long the issue has persisted and who is affected.")

    sentiment, urgency = infer_sentiment_and_urgency(
        normalized_for_match, best_cat.get("default_priority", "Medium")
    )
    raw_conf = 0.56 + min(0.40, best_score * 0.45)
    if len(text_clean) < 22:
        raw_conf -= 0.16
    confidence = max(0.35, min(0.96, round(raw_conf, 3)))

    fallback_used = bool(llm_fallback_reason)
    extractor_engine = "multilingual-deterministic-fallback"
    if fallback_used:
        confidence = min(confidence, 0.65)
        extractor_engine = "llm-safe-review-fallback"
        missing_details.append(
            "Automated review fallback used due to unstructured/unavailable LLM response; officer review recommended."
        )

    ai_summary = mask_pii(
        f"[{detected_lang.upper()} -> {best_cat['category']}: {best_cat.get('subcategory', '')}] {text_clean}"
    )

    return {
        "original_language": detected_lang,
        "transcript": text_clean,
        "ai_summary": ai_summary,
        "sentiment": sentiment,
        "suggested_category_id": best_cat["category_id"],
        "responsible_department_id": best_cat.get("responsible_department_id"),
        "category": best_cat["category"],
        "subcategory": best_cat.get("subcategory", ""),
        "broad_location_taluka": taluka,
        "broad_location_locality": locality,
        "urgency": urgency,
        "missing_details": missing_details,
        "confidence": confidence,
        "confirmation_prompt": build_confirmation_prompt(
            detected_lang,
            best_cat["category"],
            best_cat.get("subcategory", ""),
            taluka,
            locality,
            missing_details,
        ),
        "extractor_engine": extractor_engine,
        "fallback_used": fallback_used,
        "suggested_status": "REVIEW_REQUIRED" if fallback_used else None,
    }
