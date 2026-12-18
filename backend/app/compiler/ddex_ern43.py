from __future__ import annotations

import datetime as dt
import json
import re
import uuid
import xml.etree.ElementTree as ET
from typing import Optional

from app.qa.helpers import clean_lyrics, to_apple_title_case
from app.schemas.qa import LocalMediaQAReport
from app.schemas.release import (
    CanonicalRelease,
    ExplicitStatus,
    ParticipantProfile,
    TargetMarket,
    TrackMetadata,
    derive_participants,
)

ERN_NS = "http://ddex.net/xml/ern/432"
MEAD_NS = "http://ddex.net/xml/mead/11"
AVS_NS = "http://ddex.net/xml/avs"
XSI_NS = "http://www.w3.org/2001/XMLSchema-instance"

ET.register_namespace("ernm", ERN_NS)
ET.register_namespace("mead", MEAD_NS)
ET.register_namespace("avs", AVS_NS)
ET.register_namespace("xsi", XSI_NS)

# Mapping from KKIRI participant roles to valid DDEX ERN 4.3.2 ContributorRole AVS values
_CONTRIB_ROLE_MAP = {
    "MainArtist": "Artist",
    "FeaturedArtist": "AssociatedPerformer",
    "AssociatedPerformer": "AssociatedPerformer",
    "Lyricist": "Lyricist",
    "Composer": "Composer",
    "Arranger": "Arranger",
    "Remixer": "Remixer",
    "MusicProducer": "StudioProducer",
    "MixingEngineer": "MixingEngineer",
    "MasteringEngineer": "MasteringEngineer",
}


def _sub(parent: ET.Element, tag: str, text: Optional[str] = None, **attrs: str) -> ET.Element:
    elem = ET.SubElement(parent, tag, attrs)
    if text is not None:
        elem.text = text
    return elem


def _sanitize_id(raw: str, fallback: str = "KKIRI_ALBUM") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", (raw or "").strip()).strip("_")
    return cleaned[:48] or fallback


def _to_iso_duration(duration_str: Optional[str], duration_sec: Optional[float] = None) -> str:
    if duration_str:
        m = re.match(r"^\s*(\d{1,3}):(\d{1,2})\s*$", duration_str)
        if m:
            mins = int(m.group(1))
            secs = int(m.group(2))
            return f"PT{mins}M{secs:02d}S"
    if duration_sec is not None and duration_sec > 0:
        total = int(round(duration_sec))
        mins, secs = divmod(total, 60)
        return f"PT{mins}M{secs:02d}S"
    return "PT0M00S"


def _map_explicit(status: ExplicitStatus) -> str:
    if status == "EXPLICIT":
        return "Explicit"
    if status == "CLEAN":
        return "ExplicitContentEdited"
    return "NotExplicit"


def _infer_release_type(release: CanonicalRelease) -> str:
    raw = (release.album.album_type.value or "").strip().lower()
    if any(k in raw for k in ("정규", "album", "lp")):
        return "Album"
    if any(k in raw for k in ("미니", "ep")):
        return "EP"
    if any(k in raw for k in ("싱글", "single")):
        return "Single"
    n = len(release.tracks)
    if n <= 2:
        return "Single"
    if n <= 6:
        return "EP"
    return "Album"


def _format_release_date(release: CanonicalRelease) -> str:
    date_raw = (release.album.release_date.value or "").strip()
    m = re.search(r"(\d{4}-\d{2}-\d{2})", date_raw)
    return m.group(1) if m else dt.date.today().isoformat()


def _collect_track_contributors(
    tr: TrackMetadata,
    album_artists: list[str],
) -> list[tuple[str, str]]:
    pairs: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()

    def push(names: list[str], ddex_role: str) -> None:
        for raw in names:
            name = (raw or "").strip()
            if not name:
                continue
            key = (name.casefold(), ddex_role)
            if key not in seen:
                seen.add(key)
                pairs.append((name, ddex_role))

    push(tr.primary_artists.value or album_artists, "MainArtist")
    push(tr.featured_artists.value or [], "FeaturedArtist")
    push(tr.with_artists.value or [], "AssociatedPerformer")
    if not tr.is_instrumental:
        push(tr.lyricist.value or [], "Lyricist")
    push(tr.composer.value or [], "Composer")
    push(tr.arranger.value or [], "Arranger")
    push(tr.remixer.value or [], "Remixer")
    push(tr.producer.value or [], "MusicProducer")
    push(tr.mixer.value or [], "MixingEngineer")
    push(tr.masterer.value or [], "MasteringEngineer")
    return pairs


def _ensure_party_references(
    release: CanonicalRelease,
    label_name: str,
) -> tuple[list[ParticipantProfile], dict[str, str], str]:
    """Guarantee every contributor and label has a valid PartyReference matching P... pattern."""
    base_parties = derive_participants(release)
    parties: list[ParticipantProfile] = []
    ref_by_name: dict[str, str] = {}
    used_refs: set[str] = set()

    for idx, p in enumerate(base_parties, start=1):
        pid = p.party_id or f"P{idx:03d}"
        if not pid.startswith("P"):
            pid = f"P{idx:03d}"
        while pid in used_refs:
            pid = f"P{len(used_refs) + 1:03d}"
        used_refs.add(pid)
        p_copy = p.model_copy(update={"party_id": pid})
        parties.append(p_copy)
        ref_by_name[p_copy.name.strip().casefold()] = pid

    album_artists = release.album.primary_artists.value or []
    for tr in release.tracks:
        for person_name, role in _collect_track_contributors(tr, album_artists):
            key = person_name.casefold()
            if key not in ref_by_name:
                pid = f"P{len(parties) + 1:03d}"
                while pid in used_refs:
                    pid = f"P{len(used_refs) + 1:03d}"
                used_refs.add(pid)
                parties.append(
                    ParticipantProfile(
                        name=person_name,
                        role=role,
                        party_id=pid,
                        ddex_roles=[role],
                    )
                )
                ref_by_name[key] = pid

    # Fallback main artist party if release has zero contributors
    if not parties:
        parties.append(
            ParticipantProfile(
                name="Unknown Artist",
                role="메인아티스트",
                party_id="P001",
                ddex_roles=["MainArtist"],
            )
        )
        ref_by_name["unknown artist"] = "P001"
        used_refs.add("P001")

    # Ensure label party reference exists for ReleaseLabelReference
    label_key = (label_name or "KKIRI").strip().casefold()
    if label_key in ref_by_name:
        label_ref = ref_by_name[label_key]
    else:
        label_ref = f"P{len(parties) + 1:03d}"
        while label_ref in used_refs:
            label_ref = f"P{len(used_refs) + 1:03d}"
        used_refs.add(label_ref)
        parties.append(
            ParticipantProfile(
                name=(label_name or "KKIRI").strip(),
                role="레이블",
                party_id=label_ref,
                ddex_roles=[],
            )
        )
        ref_by_name[label_key] = label_ref

    return parties, ref_by_name, label_ref


def _territory_codes(release: CanonicalRelease) -> list[str]:
    raw = (release.album.release_country.value or "").strip().upper()
    if raw in ("KR", "KOR", "대한민국", "한국", "국내"):
        return ["KR"]
    return ["Worldwide"]


def compile_ddex_ern43_xml(
    release: CanonicalRelease,
    sender_dpid: str = "PADPIDA0000000001A",
    recipient_dpid: str = "PADPIDA0000000002A",
    media_report: Optional[LocalMediaQAReport] = None,
) -> bytes:
    """Compile a CanonicalRelease into schema-valid DDEX ERN 4.3.2 XML bytes."""
    lang = (release.editorial_pitch.language_iso or "ko").strip() or "ko"
    root = ET.Element(
        f"{{{ERN_NS}}}NewReleaseMessage",
        {
            f"{{{XSI_NS}}}schemaLocation": (
                f"{ERN_NS} http://service.ddex.net/xml/ern/432/release-notification.xsd"
            ),
            "AvsVersionId": "3",
            "LanguageAndScriptCode": lang,
            "ReleaseProfileVersionId": "Audio",
        },
    )

    a = release.album
    alb_title_kr = a.title_kr.value or a.title_en.value or "Untitled Release"
    alb_title_en = to_apple_title_case(a.title_en.value or alb_title_kr)
    album_artists = a.primary_artists.value or ["Unknown Artist"]
    display_album_artist = ", ".join(album_artists) or "Unknown Artist"
    label_display = (a.label_name.value or display_album_artist or "KKIRI").strip()
    album_id_slug = _sanitize_id(alb_title_en or alb_title_kr, "KKIRI_RELEASE")
    release_date_iso = _format_release_date(release)
    rel_year = release_date_iso[:4]
    genre_text = (a.genre_primary.value or "Pop").strip()

    # 1. MessageHeader (ern432 MessageHeader sequence)
    hdr = _sub(root, "MessageHeader")
    _sub(hdr, "MessageThreadId", f"KKIRI-{album_id_slug}")
    _sub(hdr, "MessageId", f"MSG-{uuid.uuid4().hex[:12].upper()}")
    sender = _sub(hdr, "MessageSender")
    _sub(sender, "PartyId", sender_dpid)
    sender_name = _sub(sender, "PartyName")
    _sub(sender_name, "FullName", label_display)
    recipient = _sub(hdr, "MessageRecipient")
    _sub(recipient, "PartyId", recipient_dpid)
    rec_name = _sub(recipient, "PartyName")
    _sub(rec_name, "FullName", "Distributor")
    _sub(
        hdr,
        "MessageCreatedDateTime",
        dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    )
    _sub(hdr, "MessageControlType", "LiveMessage")

    # 2. PartyList (PartyReference + CHOICE(PartyName/PartyId))
    parties, ref_by_name, label_party_ref = _ensure_party_references(release, label_display)
    party_list = _sub(root, "PartyList")
    for p in parties:
        p_el = _sub(party_list, "Party")
        _sub(p_el, "PartyReference", p.party_id or "P001")
        if p.isni:
            pid_el = _sub(p_el, "PartyId")
            _sub(pid_el, "ISNI", p.isni)
        pn = _sub(p_el, "PartyName")
        _sub(pn, "FullName", p.name)

    # 3. ResourceList
    res_list = _sub(root, "ResourceList")
    audio_by_name = (
        {af.filename.casefold(): af for af in media_report.audio_files}
        if media_report
        else {}
    )
    track_res_refs: list[str] = []
    first_artist_ref = ref_by_name.get(album_artists[0].strip().casefold(), parties[0].party_id or "P001")

    for idx, tr in enumerate(release.tracks, start=1):
        res_ref = f"A{idx}"
        track_res_refs.append(res_ref)
        sr = _sub(res_list, "SoundRecording")
        _sub(sr, "ResourceReference", res_ref)
        _sub(sr, "Type", "MusicalWorkSoundRecording")

        edition = _sub(sr, "SoundRecordingEdition")
        res_id = _sub(edition, "ResourceId")
        if tr.isrc.value and tr.isrc.value.strip():
            _sub(res_id, "ISRC", tr.isrc.value.strip())
        else:
            _sub(
                res_id,
                "ProprietaryId",
                f"KKIRI-{album_id_slug}-T{tr.track_no:02d}",
                Namespace=f"DPID:{sender_dpid}",
            )

        p_line_text = (a.p_line.value or "").strip() or f"(P) {rel_year} {label_display}"
        p_line_el = _sub(edition, "PLine")
        _sub(p_line_el, "Year", rel_year)
        _sub(p_line_el, "PLineText", p_line_text)

        tech = _sub(edition, "TechnicalDetails")
        _sub(tech, "TechnicalResourceDetailsReference", f"T{idx}")
        matched_audio = (
            audio_by_name.get((tr.audio_filename.value or "").casefold())
            if tr.audio_filename.value
            else None
        )
        if tr.audio_filename.value or (matched_audio and matched_audio.sha256):
            df = _sub(tech, "DeliveryFile")
            _sub(df, "Type", "AudioFile")
            file_el = _sub(df, "File")
            _sub(file_el, "URI", tr.audio_filename.value or f"track_{tr.track_no:02d}.wav")
            if matched_audio and matched_audio.sha256:
                hs = _sub(file_el, "HashSum")
                _sub(hs, "Algorithm", "SHA-256")
                _sub(hs, "HashSumValue", matched_audio.sha256)

        tr_title = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
        _sub(sr, "DisplayTitleText", tr_title, LanguageAndScriptCode=lang)
        dt_el = _sub(sr, "DisplayTitle", LanguageAndScriptCode=lang, ApplicableTerritoryCode="Worldwide", IsDefault="true")
        _sub(dt_el, "TitleText", tr_title)

        tr_artists = tr.primary_artists.value or album_artists
        _sub(sr, "DisplayArtistName", ", ".join(tr_artists) or display_album_artist, LanguageAndScriptCode=lang)

        for seq, art_name in enumerate(tr_artists, start=1):
            a_ref = ref_by_name.get(art_name.strip().casefold(), first_artist_ref)
            da = _sub(sr, "DisplayArtist", SequenceNumber=str(seq))
            _sub(da, "ArtistPartyReference", a_ref)
            _sub(da, "DisplayArtistRole", "MainArtist")

        ai_disc = tr.ai_disclosure
        ai_level = ai_disc.classify(tr.is_instrumental) if ai_disc is not None else "NONE"
        ai_map = {"NONE": "None", "PARTIAL": "Partly", "FULL": "All"}

        for seq, (person_name, ddex_role) in enumerate(
            _collect_track_contributors(tr, album_artists), start=1
        ):
            mapped_role = _CONTRIB_ROLE_MAP.get(ddex_role)
            if not mapped_role:
                continue
            contrib = _sub(sr, "Contributor", SequenceNumber=str(seq))
            _sub(contrib, "ContributorPartyReference", ref_by_name[person_name.casefold()])
            role_el = _sub(contrib, "Role")
            _sub(role_el, "Value", mapped_role)
            if ai_level != "NONE" and ai_disc is not None:
                part_ai = None
                if ddex_role == "Composer" and ai_disc.composition != "HUMAN":
                    part_ai = "All" if ai_disc.composition == "AI" else "Partly"
                elif ddex_role == "Lyricist" and ai_disc.lyrics in ("AI", "HUMAN_AND_AI"):
                    part_ai = "All" if ai_disc.lyrics == "AI" else "Partly"
                elif ddex_role == "Arranger" and ai_disc.arrangement != "HUMAN":
                    part_ai = "All" if ai_disc.arrangement == "AI" else "Partly"
                elif ddex_role in ("MainArtist", "FeaturedArtist") and ai_disc.vocal in ("AI", "HUMAN_AND_AI"):
                    part_ai = "All" if ai_disc.vocal == "AI" else "Partly"
                if part_ai:
                    _sub(contrib, "AiContribution", part_ai)

        dur_iso = _to_iso_duration(
            tr.duration.value,
            matched_audio.duration_sec if matched_audio else None,
        )
        _sub(sr, "Duration", dur_iso)
        _sub(sr, "ParentalWarningType", _map_explicit(tr.explicit))
        _sub(sr, "ContainsAI", ai_map.get(ai_level, "None"))
        if tr.is_instrumental:
            _sub(sr, "IsInstrumental", "true")

    # Cover Art Image Resource (ResourceReference must match A[_0-9a-zA-Z-]+)
    cov = media_report.cover_art if media_report else None
    img_res_ref = f"A{len(track_res_refs) + 1}"
    img = _sub(res_list, "Image")
    _sub(img, "ResourceReference", img_res_ref)
    _sub(img, "Type", "FrontCoverImage")
    img_rid = _sub(img, "ResourceId")
    _sub(
        img_rid,
        "ProprietaryId",
        f"KKIRI-{album_id_slug}-COVER",
        Namespace=f"DPID:{sender_dpid}",
    )
    img_tech = _sub(img, "TechnicalDetails")
    _sub(img_tech, "TechnicalResourceDetailsReference", "T_IMG1")
    art_ai_map = {"NONE": "None", "PARTIAL": "Partial", "FULL": "Full"}
    art_ai = (release.risk_gates.ai_usage_artwork or "NONE").upper()
    if art_ai in ("PARTIAL", "FULL"):
        _sub(img, "ContainsAI", art_ai_map.get(art_ai, "Partial"))
    if cov:
        _sub(img_tech, "ImageHeight", str(cov.height), UnitOfMeasure="Pixel")
        _sub(img_tech, "ImageWidth", str(cov.width), UnitOfMeasure="Pixel")
        if cov.filename or cov.sha256:
            cov_file = _sub(img_tech, "File")
            _sub(cov_file, "URI", cov.filename or "cover.jpg")
            if cov.sha256:
                hs = _sub(cov_file, "HashSum")
                _sub(hs, "Algorithm", "SHA-256")
                _sub(hs, "HashSumValue", cov.sha256)

    # 4. ReleaseList
    rel_list = _sub(root, "ReleaseList")
    main_rel = _sub(rel_list, "Release")
    _sub(main_rel, "ReleaseReference", "R0")
    _sub(main_rel, "ReleaseType", _infer_release_type(release))
    main_rel_id = _sub(main_rel, "ReleaseId")
    if a.upc.value and a.upc.value.strip():
        _sub(main_rel_id, "ICPN", a.upc.value.strip())
    else:
        _sub(
            main_rel_id,
            "ProprietaryId",
            f"KKIRI-{album_id_slug}",
            Namespace=f"DPID:{sender_dpid}",
        )
    _sub(main_rel, "DisplayTitleText", alb_title_kr, LanguageAndScriptCode=lang)
    main_dt = _sub(main_rel, "DisplayTitle", LanguageAndScriptCode=lang, ApplicableTerritoryCode="Worldwide", IsDefault="true")
    _sub(main_dt, "TitleText", alb_title_kr)
    _sub(main_rel, "DisplayArtistName", display_album_artist, LanguageAndScriptCode=lang)

    for seq, art_name in enumerate(album_artists, start=1):
        a_ref = ref_by_name.get(art_name.strip().casefold(), first_artist_ref)
        da = _sub(main_rel, "DisplayArtist", SequenceNumber=str(seq))
        _sub(da, "ArtistPartyReference", a_ref)
        _sub(da, "DisplayArtistRole", "MainArtist")

    _sub(main_rel, "ReleaseLabelReference", label_party_ref)
    p_rel = _sub(main_rel, "PLine")
    _sub(p_rel, "Year", rel_year)
    _sub(p_rel, "PLineText", (a.p_line.value or "").strip() or f"(P) {rel_year} {label_display}")
    c_rel = _sub(main_rel, "CLine")
    _sub(c_rel, "Year", rel_year)
    _sub(c_rel, "CLineText", (a.c_line.value or "").strip() or f"(C) {rel_year} {label_display}")

    dg = _sub(main_rel, "DisplayGenre", LanguageAndScriptCode=lang, ApplicableTerritoryCode="Worldwide")
    _sub(dg, "GenreText", genre_text)
    _sub(main_rel, "ReleaseDate", release_date_iso)

    r_group = _sub(main_rel, "ResourceGroup")
    _sub(r_group, "DisplaySequence", "1")
    for seq, res_ref in enumerate(track_res_refs, start=1):
        ci = _sub(r_group, "ResourceGroupContentItem")
        _sub(ci, "SequenceNumber", str(seq))
        _sub(ci, "DisplaySequence", str(seq))
        _sub(ci, "ReleaseResourceReference", res_ref)
    img_ci = _sub(r_group, "ResourceGroupContentItem")
    _sub(img_ci, "NoDisplaySequence", "true")
    _sub(img_ci, "ReleaseResourceReference", img_res_ref)

    # TrackReleases
    track_rel_refs: list[str] = []
    for idx, tr in enumerate(release.tracks, start=1):
        r_ref = f"R{idx}"
        track_rel_refs.append(r_ref)
        t_rel = _sub(rel_list, "TrackRelease")
        _sub(t_rel, "ReleaseReference", r_ref)
        tr_id = _sub(t_rel, "ReleaseId")
        _sub(
            tr_id,
            "ProprietaryId",
            f"KKIRI-{album_id_slug}-TR{idx:02d}",
            Namespace=f"DPID:{sender_dpid}",
        )
        _sub(t_rel, "ReleaseResourceReference", f"A{idx}")
        _sub(t_rel, "ReleaseLabelReference", label_party_ref)
        tdg = _sub(t_rel, "DisplayGenre", LanguageAndScriptCode=lang, ApplicableTerritoryCode="Worldwide")
        _sub(tdg, "GenreText", genre_text)

    # 5. DealList
    deal_list = _sub(root, "DealList")
    rel_deal = _sub(deal_list, "ReleaseDeal")
    _sub(rel_deal, "DealReleaseReference", "R0")
    for r_ref in track_rel_refs:
        _sub(rel_deal, "DealReleaseReference", r_ref)
    deal = _sub(rel_deal, "Deal")
    terms = _sub(deal, "DealTerms")
    for terr in _territory_codes(release):
        _sub(terms, "TerritoryCode", terr)
    vp = _sub(terms, "ValidityPeriod")
    _sub(vp, "StartDate", release_date_iso)
    _sub(terms, "CommercialModelType", "SubscriptionModel")
    _sub(terms, "UseType", "OnDemandStream")
    _sub(terms, "UseType", "PermanentDownload")

    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def compile_ddex_mead11_xml(
    release: CanonicalRelease,
    sender_dpid: str = "PADPIDA0000000001A",
    recipient_dpid: str = "PADPIDA0000000002A",
) -> bytes:
    """Compile editorial pitching & enrichment metadata into schema-valid DDEX MEAD 1.1 XML bytes."""
    lang = (release.editorial_pitch.language_iso or "ko").strip() or "ko"
    root = ET.Element(
        f"{{{MEAD_NS}}}MeadMessage",
        {
            f"{{{XSI_NS}}}schemaLocation": (
                f"{MEAD_NS} http://service.ddex.net/xml/mead/11/media-enrichment-and-description.xsd"
            ),
            "AvsVersionId": "3",
            "LanguageAndScriptCode": lang,
        },
    )

    a = release.album
    ep = release.editorial_pitch
    alb_title_kr = a.title_kr.value or a.title_en.value or "Untitled Release"
    alb_title_en = to_apple_title_case(a.title_en.value or alb_title_kr)
    album_id_slug = _sanitize_id(alb_title_en or alb_title_kr, "KKIRI_RELEASE")
    display_album_artist = ", ".join(a.primary_artists.value or ["Unknown Artist"])

    # 1. MessageHeader
    hdr = _sub(root, "MessageHeader")
    _sub(hdr, "MessageThreadId", f"KKIRI-MEAD-{album_id_slug}")
    _sub(hdr, "MessageId", f"MEAD-{uuid.uuid4().hex[:12].upper()}")
    sender = _sub(hdr, "MessageSender")
    _sub(sender, "PartyId", sender_dpid)
    sn = _sub(sender, "PartyName")
    _sub(sn, "FullName", a.label_name.value or "KKIRI")
    recipient = _sub(hdr, "MessageRecipient")
    _sub(recipient, "PartyId", recipient_dpid)
    rn = _sub(recipient, "PartyName")
    _sub(rn, "FullName", "Distributor")
    _sub(
        hdr,
        "MessageCreatedDateTime",
        dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    )

    # 2. ResourceInformationList (Tracks enrichment: mood, instruments, lyrics, focus comment)
    if release.tracks:
        ril = _sub(root, "ResourceInformationList")
        for tr in release.tracks:
            ri = _sub(ril, "ResourceInformation")
            rs = _sub(ri, "ResourceSummary")
            r_id = _sub(rs, "ResourceId")
            if tr.isrc.value and tr.isrc.value.strip():
                _sub(r_id, "ISRC", tr.isrc.value.strip())
            else:
                _sub(
                    r_id,
                    "ProprietaryId",
                    f"KKIRI-{album_id_slug}-T{tr.track_no:02d}",
                    Namespace=f"DPID:{sender_dpid}",
                )
            tr_title = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
            dt_el = _sub(rs, "DisplayTitle", LanguageAndScriptCode=lang)
            tt_el = _sub(dt_el, "TitleText")
            _sub(tt_el, "Title", tr_title)
            dan_el = _sub(rs, "DisplayArtistName")
            _sub(
                dan_el,
                "Name",
                ", ".join(tr.primary_artists.value or a.primary_artists.value or ["Unknown Artist"]),
            )

            if tr.is_title_track:
                foc = _sub(ri, "Focus")
                _sub(foc, "Comment", "Focus Track (Title Track)")

            for inst in ep.key_instruments:
                if inst.strip():
                    iu = _sub(ri, "InstrumentUsed")
                    _sub(iu, "Value", "UserDefined", UserDefinedValue=inst.strip())

            if ep.primary_mood and ep.primary_mood.strip():
                mood = _sub(ri, "Mood")
                _sub(mood, "Value", "UserDefined", UserDefinedValue=ep.primary_mood.strip())

            if not tr.is_instrumental and tr.lyrics.value and tr.lyrics.value.strip():
                cleaned, _ = clean_lyrics(tr.lyrics.value)
                if cleaned.strip():
                    lyr = _sub(ri, "Lyrics", LyricsType="Complete")
                    _sub(lyr, "Text", cleaned.strip(), Format="UTF8Text")
                    _sub(lyr, "LanguageAndScriptOfLyrics", ep.language_iso or "ko")

    # 3. ReleaseInformationList (Album enrichment)
    rel_list = _sub(root, "ReleaseInformationList")
    rel_info = _sub(rel_list, "ReleaseInformation")
    rel_sum = _sub(rel_info, "ReleaseSummary")
    rel_id = _sub(rel_sum, "ReleaseId")
    if a.upc.value and a.upc.value.strip():
        _sub(rel_id, "ICPN", a.upc.value.strip())
    else:
        _sub(
            rel_id,
            "ProprietaryId",
            f"KKIRI-{album_id_slug}",
            Namespace=f"DPID:{sender_dpid}",
        )
    rel_dt = _sub(rel_sum, "DisplayTitle", LanguageAndScriptCode=lang)
    rel_tt = _sub(rel_dt, "TitleText")
    _sub(rel_tt, "Title", alb_title_kr)
    rel_dan = _sub(rel_sum, "DisplayArtistName")
    _sub(rel_dan, "Name", display_album_artist)

    if ep.primary_mood and ep.primary_mood.strip():
        mood = _sub(rel_info, "Mood")
        _sub(mood, "Value", "UserDefined", UserDefinedValue=ep.primary_mood.strip())

    note_parts = []
    if a.description.value and a.description.value.strip():
        note_parts.append(a.description.value.strip())
    if ep.marketing_drivers and ep.marketing_drivers.strip():
        note_parts.append(f"Marketing: {ep.marketing_drivers.strip()}")
    if note_parts:
        cn = _sub(rel_info, "CommentaryNote")
        _sub(cn, "Text", "\n\n".join(note_parts))
        _sub(cn, "CommentaryNoteType", "UserDefined", UserDefinedValue="EditorialPitch")

    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def build_ddex_batch_bundle(
    release: CanonicalRelease,
    target_market: TargetMarket = "BOTH",
    sender_dpid: str = "PADPIDA0000000001A",
    recipient_dpid: str = "PADPIDA0000000002A",
    media_report: Optional[LocalMediaQAReport] = None,
) -> dict[str, bytes]:
    """Assemble timestamped DDEX ERN 4.3.2 + MEAD 1.1 batch folder entries."""
    batch_id = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d%H%M%S001")
    alb_raw = release.album.title_en.value or release.album.title_kr.value or "kkiri_release"
    album_id = _sanitize_id(alb_raw, "kkiri_release")

    ern_bytes = compile_ddex_ern43_xml(
        release,
        sender_dpid=sender_dpid,
        recipient_dpid=recipient_dpid,
        media_report=media_report,
    )
    mead_bytes = compile_ddex_mead11_xml(
        release,
        sender_dpid=sender_dpid,
        recipient_dpid=recipient_dpid,
    )

    resources_manifest: list[dict[str, object]] = []
    if media_report:
        for af in media_report.audio_files:
            resources_manifest.append(
                {
                    "type": "SoundRecording",
                    "filename": af.filename,
                    "sha256": af.sha256,
                    "byte_size": af.byte_size,
                    "sample_rate": af.sample_rate,
                    "bit_depth": af.bit_depth,
                }
            )
        if media_report.cover_art:
            cov = media_report.cover_art
            resources_manifest.append(
                {
                    "type": "FrontCoverImage",
                    "filename": cov.filename,
                    "sha256": cov.sha256,
                    "byte_size": cov.byte_size,
                    "width": cov.width,
                    "height": cov.height,
                }
            )

    manifest_payload = {
        "batch_id": batch_id,
        "standard": "DDEX ERN 4.3.2 + MEAD 1.1",
        "target_market": target_market,
        "sender_dpid": sender_dpid,
        "recipient_dpid": recipient_dpid,
        "resources": resources_manifest,
    }

    return {
        f"{batch_id}/{album_id}.xml": ern_bytes,
        f"{batch_id}/{album_id}_mead.xml": mead_bytes,
        f"{batch_id}/resources/manifest.json": json.dumps(
            manifest_payload, ensure_ascii=False, indent=2
        ).encode("utf-8"),
    }
