import hashlib
import logging
from dataclasses import dataclass

import httpx
import trafilatura
from bs4 import BeautifulSoup

from app.config import settings
from app.security import UnsafeURLError, checked_redirect, validate_public_url

logger = logging.getLogger(__name__)


@dataclass
class ExtractedPage:
    title: str
    sections: list[tuple[str, str]]
    content_hash: str


def fetch_html(url: str) -> tuple[str, str]:
    current = validate_public_url(url)
    headers = {"User-Agent": "WebMindResearchBot/1.0 (+https://example.com)"}
    try:
        with httpx.Client(timeout=settings.request_timeout_seconds, follow_redirects=False, headers=headers) as client:
            for _ in range(6):
                with client.stream("GET", current) as response:
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise ValueError("The page redirected without a destination.")
                        current = checked_redirect(current, location)
                        continue
                    response.raise_for_status()
                    content_type = response.headers.get("content-type", "").lower()
                    if "text/html" not in content_type and "application/xhtml+xml" not in content_type:
                        raise ValueError("This URL did not return an HTML page.")
                    length = response.headers.get("content-length")
                    if length and int(length) > settings.max_page_bytes:
                        raise ValueError("The page is larger than the allowed size limit.")
                    body = bytearray()
                    for part in response.iter_bytes():
                        body.extend(part)
                        if len(body) > settings.max_page_bytes:
                            raise ValueError("The page is larger than the allowed size limit.")
                    return body.decode(response.encoding or "utf-8", errors="replace"), current
            raise ValueError("The page redirected too many times.")
    except httpx.TimeoutException as exc:
        raise ValueError("The page request timed out.") from exc
    except httpx.HTTPStatusError as exc:
        raise ValueError(f"The page returned HTTP {exc.response.status_code}.") from exc


def extract_page(html: str, url: str) -> ExtractedPage:
    soup = BeautifulSoup(html, "html.parser")
    for node in soup.select("script, style, nav, footer, header, noscript, iframe"):
        node.decompose()
    title = soup.title.get_text(" ", strip=True) if soup.title else url
    content = trafilatura.extract(html, include_comments=False, include_tables=True)
    if not content or not content.strip():
        content = soup.get_text(" ", strip=True)
    if not content or not content.strip():
        raise ValueError("No readable page content could be extracted.")
    sections: list[tuple[str, str]] = []
    current_heading = ""
    current_paragraphs: list[str] = []
    body = soup.body or soup
    for node in body.find_all(["h1", "h2", "h3", "p", "li"], recursive=True):
        text = node.get_text(" ", strip=True)
        if not text:
            continue
        if node.name in {"h1", "h2", "h3"}:
            if current_paragraphs:
                sections.append((current_heading, " ".join(current_paragraphs)))
                current_paragraphs = []
            current_heading = text[:500]
        else:
            current_paragraphs.append(text)
    if current_paragraphs:
        sections.append((current_heading, " ".join(current_paragraphs)))
    if not sections:
        sections = [("", content)]
    digest = hashlib.sha256(" ".join(content.split()).encode("utf-8")).hexdigest()
    return ExtractedPage(title=title[:500], sections=sections, content_hash=digest)


def ingest_url(url: str) -> ExtractedPage:
    try:
        html, final_url = fetch_html(url)
    except UnsafeURLError:
        raise
    except Exception:
        logger.exception("Page fetch failed")
        raise
    return extract_page(html, final_url)

