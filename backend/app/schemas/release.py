from __future__ import annotations

from typing import Generic, Literal, Optional, TypeVar
from pydantic import BaseModel, Field

T = TypeVar("T")

TargetMarket = Literal["KR", "GLOBAL", "BOTH"]
ExtractionMode = Literal["EXPLICIT", "INFERRED", "MISSING"]
TrustTier = Literal["green_auto", "yellow_check", "red_manual"]
AIUsageLevel = Literal["NONE", "PARTIAL", "FULL"]
TrackAIParticipation = Literal["HUMAN", "HUMAN_AND_AI", "AI"]
TrackAIParticipationOpt = Literal["HUMAN", "HUMAN_AND_AI", "AI", "NA"]
ExplicitStatus = Literal["NOT_EXPLICIT", "EXPLICIT", "CLEAN"]


class ExtractedField(BaseModel, Generic[T]):
    value: Optional[T] = None
    original_value: Optional[T] = None
    source_quote: Optional[str] = None
    char_start: Optional[int] = None
    char_end: Optional[int] = None
    mode: ExtractionMode = "MISSING"
    confidence: float = 0.0
    trust_tier: TrustTier = "red_manual"
    trust_warnings: list[str] = Field(default_factory=list)


def empty_str_field() -> ExtractedField[str]:
    return ExtractedField[str](value=None, mode="MISSING", confidence=0.0)


def empty_list_field() -> ExtractedField[list[str]]:
    return ExtractedField[list[str]](value=[], mode="MISSING", confidence=0.0)


class TrackAIDisclosure(BaseModel):
    """YouTube / Sound Republica track-level generative AI disclosure."""

    used_ai: bool = False
    composition: TrackAIParticipation = "HUMAN"
    lyrics: TrackAIParticipationOpt = "HUMAN"
    vocal: TrackAIParticipationOpt = "HUMAN"
    arrangement: TrackAIParticipation = "HUMAN"

    def classify(self, is_instrumental: bool = False) -> AIUsageLevel:
        """Compute official track classification: NONE / PARTIAL / FULL."""
        if not self.used_ai:
            return "NONE"
        active: list[str] = [self.composition, self.arrangement]
        if not is_instrumental and self.lyrics != "NA":
            active.append(self.lyrics)
        if not is_instrumental and self.vocal != "NA":
            active.append(self.vocal)
        if all(x == "HUMAN" for x in active):
            return "NONE"
        if all(x == "AI" for x in active):
            return "FULL"
        return "PARTIAL"


class RiskGates(BaseModel):
    uses_leased_beat_or_nonexclusive_sample: bool = False
    youtube_content_id: bool = False
    meta_rights_manager: bool = False
    ai_usage_audio: Optional[AIUsageLevel] = None
    ai_usage_composition: Optional[AIUsageLevel] = None
    ai_usage_artwork: Optional[AIUsageLevel] = None
    has_prev_melon_release: bool = False
    melon_artist_url: Optional[str] = None
    komca_alias_registered: bool = False
    komca_planned: bool = False
    target_tidal: bool = False


class TrackMetadata(BaseModel):
    disc_no: int = 1
    track_no: int = 1
    is_title_track: bool = False
    title_kr: ExtractedField[str] = Field(default_factory=empty_str_field)
    title_en: ExtractedField[str] = Field(default_factory=empty_str_field)
    version: ExtractedField[str] = Field(default_factory=empty_str_field)
    primary_artists: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    is_permanent_group: bool = False
    featured_artists: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    with_artists: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    remixer: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    lyricist: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    composer: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    arranger: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    producer: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    mixer: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    masterer: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    rights_shares: dict[str, float] = Field(default_factory=dict)
    isrc: ExtractedField[str] = Field(default_factory=empty_str_field)
    uci: ExtractedField[str] = Field(default_factory=empty_str_field)
    track_code: ExtractedField[str] = Field(default_factory=empty_str_field)
    explicit: ExplicitStatus = "NOT_EXPLICIT"
    is_instrumental: bool = False
    is_cover: bool = False
    language_audio: ExtractedField[str] = Field(default_factory=empty_str_field)
    lyrics: ExtractedField[str] = Field(default_factory=empty_str_field)
    audio_filename: ExtractedField[str] = Field(default_factory=empty_str_field)
    duration: ExtractedField[str] = Field(default_factory=empty_str_field)
    remarks: ExtractedField[str] = Field(default_factory=empty_str_field)
    genre: ExtractedField[str] = Field(default_factory=empty_str_field)
    beat_purchased: Optional[bool] = None
    ai_disclosure: Optional[TrackAIDisclosure] = None


class AlbumMetadata(BaseModel):
    title_kr: ExtractedField[str] = Field(default_factory=empty_str_field)
    title_en: ExtractedField[str] = Field(default_factory=empty_str_field)
    primary_artists: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    primary_artists_en: ExtractedField[list[str]] = Field(default_factory=empty_list_field)
    is_permanent_group: bool = False
    melon_artist_url: ExtractedField[str] = Field(default_factory=empty_str_field)
    album_type: ExtractedField[str] = Field(default_factory=empty_str_field)
    release_date: ExtractedField[str] = Field(default_factory=empty_str_field)
    release_time: ExtractedField[str] = Field(default_factory=empty_str_field)
    service_date: ExtractedField[str] = Field(default_factory=empty_str_field)
    release_country: ExtractedField[str] = Field(default_factory=empty_str_field)
    label_name: ExtractedField[str] = Field(default_factory=empty_str_field)
    label_name_en: ExtractedField[str] = Field(default_factory=empty_str_field)
    p_line: ExtractedField[str] = Field(default_factory=empty_str_field)
    c_line: ExtractedField[str] = Field(default_factory=empty_str_field)
    genre_primary: ExtractedField[str] = Field(default_factory=empty_str_field)
    genre_sub: ExtractedField[str] = Field(default_factory=empty_str_field)
    upc: ExtractedField[str] = Field(default_factory=empty_str_field)
    uci: ExtractedField[str] = Field(default_factory=empty_str_field)
    album_code: ExtractedField[str] = Field(default_factory=empty_str_field)
    release_category: ExtractedField[str] = Field(default_factory=empty_str_field)
    description: ExtractedField[str] = Field(default_factory=empty_str_field)
    artist_bio: ExtractedField[str] = Field(default_factory=empty_str_field)
    instagram_url: ExtractedField[str] = Field(default_factory=empty_str_field)
    youtube_url: ExtractedField[str] = Field(default_factory=empty_str_field)
    cover_designer: ExtractedField[str] = Field(default_factory=empty_str_field)
    global_title_display_mode: Optional[Literal["MIXED", "KR", "EN"]] = None


DDEXRoleCode = Literal[
    "MainArtist",
    "FeaturedArtist",
    "AssociatedPerformer",
    "Lyricist",
    "Composer",
    "Arranger",
    "Remixer",
    "MusicProducer",
    "MixingEngineer",
    "MasteringEngineer",
]

KR_ROLE_TO_DDEX: dict[str, DDEXRoleCode] = {
    "메인아티스트": "MainArtist",
    "피처링": "FeaturedArtist",
    "합동아티스트": "AssociatedPerformer",
    "작사": "Lyricist",
    "작곡": "Composer",
    "편곡": "Arranger",
    "리믹서": "Remixer",
    "프로듀서": "MusicProducer",
    "믹싱": "MixingEngineer",
    "마스터링": "MasteringEngineer",
}


class ParticipantProfile(BaseModel):
    name: str
    real_name: Optional[str] = None
    role: Optional[str] = None
    is_new: Optional[bool] = None
    melon_url: Optional[str] = None
    spotify_url: Optional[str] = None
    apple_music_url: Optional[str] = None
    youtube_music_url: Optional[str] = None
    party_id: Optional[str] = None
    ddex_roles: list[str] = Field(default_factory=list)
    isni: Optional[str] = None
    ipi: Optional[str] = None


class EditorialPitchMeta(BaseModel):
    primary_mood: Optional[str] = None
    key_instruments: list[str] = Field(default_factory=list)
    language_iso: str = "ko"
    marketing_drivers: Optional[str] = None


class UnmappedSpan(BaseModel):
    text: str
    char_start: int
    char_end: int
    hint: Optional[str] = None


class CanonicalRelease(BaseModel):
    album: AlbumMetadata = Field(default_factory=AlbumMetadata)
    tracks: list[TrackMetadata] = Field(default_factory=list)
    risk_gates: RiskGates = Field(default_factory=RiskGates)
    participants: list[ParticipantProfile] = Field(default_factory=list)
    editorial_pitch: EditorialPitchMeta = Field(default_factory=EditorialPitchMeta)
    unmapped_spans: list[UnmappedSpan] = Field(default_factory=list)
    raw_memo: str = ""


def derive_participants(release: CanonicalRelease) -> list[ParticipantProfile]:
    """Return explicit participants or synthesize deduplicated participant rows from album/track credits."""
    if release.participants:
        return list(release.participants)

    order: list[str] = []
    roles_by_name: dict[str, list[str]] = {}
    melon_by_name: dict[str, Optional[str]] = {}

    def add_person(raw_name: str, role: str, melon_url: Optional[str] = None) -> None:
        name = (raw_name or "").strip()
        if not name:
            return
        key = name.casefold()
        if key not in roles_by_name:
            order.append(name)
            roles_by_name[key] = []
            melon_by_name[key] = None
        if role not in roles_by_name[key]:
            roles_by_name[key].append(role)
        if melon_url and not melon_by_name[key]:
            melon_by_name[key] = melon_url

    album_melon = (release.risk_gates.melon_artist_url or release.album.melon_artist_url.value or "").strip() or None
    album_artists = release.album.primary_artists.value or []
    for idx, artist in enumerate(album_artists):
        add_person(artist, "메인아티스트", album_melon if idx == 0 else None)

    for tr in release.tracks:
        for artist in (tr.primary_artists.value or []):
            add_person(artist, "메인아티스트")
        for feat in (tr.featured_artists.value or []):
            add_person(feat, "피처링")
        for wa in (tr.with_artists.value or []):
            add_person(wa, "합동아티스트")
        for rmx in (tr.remixer.value or []):
            add_person(rmx, "리믹서")
        if not tr.is_instrumental:
            for lyr in (tr.lyricist.value or []):
                add_person(lyr, "작사")
        for comp in (tr.composer.value or []):
            add_person(comp, "작곡")
        for arr in (tr.arranger.value or []):
            add_person(arr, "편곡")
        for prod in (tr.producer.value or []):
            add_person(prod, "프로듀서")
        for mix in (tr.mixer.value or []):
            add_person(mix, "믹싱")
        for mst in (tr.masterer.value or []):
            add_person(mst, "마스터링")

    out: list[ParticipantProfile] = []
    for idx, display_name in enumerate(order, start=1):
        key = display_name.casefold()
        m_url = melon_by_name[key]
        kr_roles = roles_by_name[key]
        ddex_roles = [
            KR_ROLE_TO_DDEX[r] for r in kr_roles if r in KR_ROLE_TO_DDEX
        ]
        out.append(
            ParticipantProfile(
                name=display_name,
                real_name=None,
                role="/".join(kr_roles),
                is_new=(False if m_url else None),
                melon_url=m_url,
                party_id=f"P{idx:03d}",
                ddex_roles=ddex_roles,
            )
        )
    return out
