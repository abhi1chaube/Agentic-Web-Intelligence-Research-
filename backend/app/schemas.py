from datetime import datetime

from pydantic import BaseModel, Field, HttpUrl, field_validator


class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class WorkspaceOut(BaseModel):
    id: str
    name: str
    created_at: datetime
    source_count: int = 0


class SourceCreate(BaseModel):
    urls: list[str] = Field(min_length=1, max_length=20)

    @field_validator("urls")
    @classmethod
    def unique_urls(cls, urls: list[str]) -> list[str]:
        normalized = list(dict.fromkeys(url.strip() for url in urls if url.strip()))
        if not normalized:
            raise ValueError("Add at least one URL.")
        return normalized


class SourceOut(BaseModel):
    id: str
    workspace_id: str
    url: str
    title: str
    status: str
    error: str | None = None


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    conversation_id: str | None = None


class ResearchRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)


class StudyRequest(BaseModel):
    source_ids: list[str] = Field(min_length=1)

