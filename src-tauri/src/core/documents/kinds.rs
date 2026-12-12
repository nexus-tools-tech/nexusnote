use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "family", rename_all = "lowercase")]
pub enum DocumentKind {
    Text {
        subtype: TextSubtype,
        #[serde(skip_serializing_if = "Option::is_none")]
        language: Option<String>,
    },
    Binary {
        subtype: BinarySubtype,
        mime: String,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TextSubtype {
    Markdown,
    Plain,
    Code,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BinarySubtype {
    Pdf,
    Image,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PdfBookmark {
    pub title: String,
    pub page: u32,
    pub level: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DocumentMeta {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<String>,
    #[serde(rename = "pageCount", skip_serializing_if = "Option::is_none")]
    pub page_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bookmarks: Option<Vec<PdfBookmark>>,
}

impl DocumentKind {
    pub fn is_text(&self) -> bool {
        matches!(self, DocumentKind::Text { .. })
    }

    pub fn is_editable(&self) -> bool {
        self.is_text()
    }
}
