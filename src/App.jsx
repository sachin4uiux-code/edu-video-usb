import React, { useState, useEffect, useRef } from "react";

import {
  Usb,
  FolderOpen,
  Search,
  Edit3,
  Play,
  Download,
  CheckCircle2,
  Sparkles,
  Tag,
  X,
  BookOpen,
} from "lucide-react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { parseAutoMetadata } from "./utils/metadataParser";

const STORAGE_KEY = "edu_usb_manual_metadata_v1";
const VIDEO_EXTENSIONS = [".mp4", ".webm", ".mkv", ".mov", ".avi"];

const UsbStorage = registerPlugin("UsbStorage");
const isNative = Capacitor.getPlatform() === "android";

export default function App() {
  const [usbMessage, setUsbMessage] = useState("");
  const [videos, setVideos] = useState([]);
  const [savedOverrides, setSavedOverrides] = useState({});
  const [selectedVideo, setSelectedVideo] = useState(null);
  const [editingVideo, setEditingVideo] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("All");
  const [videoUrl, setVideoUrl] = useState(null);

  const folderInputRef = useRef(null);

  // Load saved manual edits from Android local storage on boot
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        setSavedOverrides(JSON.parse(raw));
      } catch (e) {
        console.error("Failed to parse saved metadata", e);
      }
    }
  }, []);

  // Create and clean up Object URLs when playing videos from USB
  useEffect(() => {
    if (selectedVideo?.fileObj?.path) {
      // Native app: stream straight from the USB drive
      const safePath = selectedVideo.fileObj.path
        .split("/")
        .map(encodeURIComponent)
        .join("/");
      setVideoUrl(Capacitor.convertFileSrc(safePath));
      return;
    }
    if (!selectedVideo?.fileObj) {
      setVideoUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedVideo.fileObj);
    setVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedVideo]);

  // Handle USB Folder Selection
  const handleUsbFolderSelect = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    // 1. Check if the USB drive contains an existing 'metadata.json' manifest
    let usbManifest = {};
    const manifestFile = files.find(
      (f) => f.name.toLowerCase() === "metadata.json",
    );
    if (manifestFile) {
      try {
        const text = await manifestFile.text();
        usbManifest = JSON.parse(text);
      } catch (err) {
        console.warn("Invalid metadata.json on USB drive", err);
      }
    }

    showVideos(files, usbManifest);
  };

  // Native app: scan the USB drive without any file picker
  const scanUsb = async () => {
    try {
      setUsbMessage("Looking for your USB drive...");
      let { granted } = await UsbStorage.checkAccess();
      if (!granted) ({ granted } = await UsbStorage.requestAccess());
      if (!granted) {
        setUsbMessage("Allow file access for this app, come back, then press the button again.");
        return;
      }
      const { drives, files, manifests } = await UsbStorage.scan();
      let usbManifest = {};
      manifests.forEach((text) => {
        try {
          usbManifest = { ...usbManifest, ...JSON.parse(text) };
        } catch (err) {
          console.warn("Invalid metadata.json on USB drive", err);
        }
      });
      showVideos(
        files.map((f) => ({ ...f, webkitRelativePath: f.relativePath })),
        usbManifest,
      );
      setUsbMessage(
        drives === 0
          ? "No USB drive found. Reconnect it and try again."
          : files.length === 0
            ? "No videos found on the USB drive."
            : "",
      );
    } catch (err) {
      setUsbMessage(err.message);
    }
  };

  const pickUsb = () =>
    isNative ? scanUsb() : folderInputRef.current?.click();

  const showVideos = (files, usbManifest) => {
    // 2. Filter video files and apply Dual Identification (Auto + Manual/Manifest)
    const videoFiles = files.filter((file) =>
      VIDEO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext)),
    );

    const processedVideos = videoFiles.map((file) => {
      const autoData = parseAutoMetadata(file);
      const manifestData = usbManifest[autoData.id];
      const localManualData = savedOverrides[autoData.id];

      // Priority: Local Manual Edits > USB metadata.json > Auto-Parsed Filename
      if (localManualData) {
        return {
          ...autoData,
          ...localManualData,
          fileObj: file,
          identificationSource: "manual",
        };
      }
      if (manifestData) {
        return {
          ...autoData,
          ...manifestData,
          fileObj: file,
          identificationSource: "manifest",
        };
      }
      return autoData;
    });

    setVideos(processedVideos);
    setSubjectFilter("All");
  };

  // Save manual metadata edits
  const handleSaveEdit = (e) => {
    e.preventDefault();
    if (!editingVideo) return;

    const { fileObj, ...serializableData } = editingVideo;
    serializableData.identificationSource = "manual";

    const updatedOverrides = {
      ...savedOverrides,
      [editingVideo.id]: serializableData,
    };

    setSavedOverrides(updatedOverrides);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedOverrides));

    setVideos((prev) =>
      prev.map((v) =>
        v.id === editingVideo.id
          ? { ...editingVideo, identificationSource: "manual" }
          : v,
      ),
    );
    setEditingVideo(null);
  };

  // Export metadata.json so user can copy it onto the USB drive
  const handleExportManifest = () => {
    const exportPayload = {};
    videos.forEach(({ fileObj, ...meta }) => {
      exportPayload[meta.id] = meta;
    });

    if (isNative) {
      UsbStorage.saveManifest({ data: JSON.stringify(exportPayload, null, 2) })
        .then(() => alert("metadata.json saved to the USB drive"))
        .catch((err) => alert(err.message));
      return;
    }

    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "metadata.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Derived filters
  const subjects = ["All", ...new Set(videos.map((v) => v.subject))];
  const filteredVideos = videos.filter((v) => {
    const matchesSubject =
      subjectFilter === "All" || v.subject === subjectFilter;
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      v.title.toLowerCase().includes(q) ||
      v.subject.toLowerCase().includes(q) ||
      v.grade.toLowerCase().includes(q) ||
      v.tags.some((t) => t.toLowerCase().includes(q));
    return matchesSubject && matchesSearch;
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Android App Bar */}
      <header className="bg-indigo-700 text-white px-4 py-4 shadow-md sticky top-0 z-10">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-7 h-7 text-indigo-200" />
            <div>
              <h1 className="text-lg font-bold leading-tight">
                EduUSB Video Library
              </h1>
              <p className="text-xs text-indigo-200">
                Offline Android OTG Metadata Manager
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {videos.length > 0 && (
              <button
                onClick={handleExportManifest}
                className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 border border-indigo-400 px-3 py-2 rounded-lg text-sm font-medium transition"
                title="Save metadata.json to copy onto your USB drive"
              >
                <Download className="w-4 h-4" />
                <span>Export JSON</span>
              </button>
            )}

            <button
              onClick={pickUsb}
              className="flex items-center gap-2 bg-white text-indigo-700 hover:bg-indigo-50 px-4 py-2 rounded-lg text-sm font-semibold shadow-sm transition"
            >
              <Usb className="w-4 h-4" />
              <span>
                {videos.length > 0 ? "Change USB Folder" : "Mount USB Folder"}
              </span>
            </button>

            {/* Hidden directory picker supported by Android WebView */}
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory="true"
              directory="true"
              multiple
              onChange={handleUsbFolderSelect}
              className="hidden"
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4">
        {videos.length === 0 ? (
          /* Empty State / Onboarding */
          <div className="mt-12 bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-lg mx-auto shadow-sm">
            <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <FolderOpen className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold mb-2">Connect Your USB Drive</h2>
            <p className="text-slate-600 text-sm mb-6 leading-relaxed">
              Plug your USB OTG flash drive into your Android device, then tap
              the button below to select your educational video folder.
            </p>
            <div className="bg-slate-50 rounded-xl p-4 text-left text-xs text-slate-600 mb-6 space-y-2 border border-slate-100">
              <p className="font-semibold text-slate-800">
                Dual Identification Supported:
              </p>
              <p>
                • <strong>Automatic:</strong> Name files like{" "}
                <code className="bg-slate-200 px-1 rounded">
                  Math_Grade8_Algebra_Equations.mp4
                </code>{" "}
                or group them in subject folders.
              </p>
              <p>
                • <strong>Manual & JSON:</strong> Edit any video's metadata in
                the app or place a{" "}
                <code className="bg-slate-200 px-1 rounded">metadata.json</code>{" "}
                file on the USB drive.
              </p>
            </div>
            <button
              onClick={pickUsb}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl shadow transition flex items-center justify-center gap-2"
            >
              <Usb className="w-5 h-5" />
              Select USB Video Directory
            </button>
            {usbMessage && (
              <p className="mt-4 text-sm text-amber-700">{usbMessage}</p>
            )}
          </div>
        ) : (
          /* Video Catalog & Filters */
          <div className="space-y-4">
            {/* Search and Subject Pills */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  placeholder="Search by title, subject, grade, or tag..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {subjects.map((subj) => (
                  <button
                    key={subj}
                    onClick={() => setSubjectFilter(subj)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                      subjectFilter === subj
                        ? "bg-indigo-600 text-white"
                        : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {subj}
                  </button>
                ))}
              </div>
            </div>

            {/* Video Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredVideos.map((video) => (
                <div
                  key={video.id}
                  className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm hover:shadow-md transition flex flex-col justify-between"
                >
                  <div>
                    {/* Badges Row */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 text-xs font-semibold rounded-md">
                          {video.subject}
                        </span>
                        <span className="px-2.5 py-0.5 bg-slate-100 text-slate-700 text-xs font-medium rounded-md">
                          {video.grade}
                        </span>
                      </div>

                      {/* Identification Method Indicator */}
                      {video.identificationSource === "auto" ? (
                        <span className="flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full font-medium">
                          <Sparkles className="w-3 h-3" /> Auto-Parsed
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-medium">
                          <CheckCircle2 className="w-3 h-3" /> Verified
                        </span>
                      )}
                    </div>

                    {/* Title & Description */}
                    <h3 className="font-bold text-base text-slate-900 mb-1">
                      {video.title}
                    </h3>
                    <p className="text-xs text-slate-500 mb-2 truncate">
                      File: {video.relativePath} ({video.fileSizeMB} MB)
                    </p>
                    {video.description && (
                      <p className="text-sm text-slate-600 line-clamp-2 mb-3">
                        {video.description}
                      </p>
                    )}

                    {/* Custom Tags */}
                    {video.tags?.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-3">
                        {video.tags.map((tag, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded"
                          >
                            <Tag className="w-2.5 h-2.5" />
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2 pt-3 border-t border-slate-100 mt-2">
                    <button
                      onClick={() => setSelectedVideo(video)}
                      className="flex-1 flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-lg text-sm font-semibold transition"
                    >
                      <Play className="w-4 h-4 fill-current" /> Watch Video
                    </button>
                    <button
                      onClick={() =>
                        setEditingVideo({
                          ...video,
                          tagsString: (video.tags || []).join(", "),
                        })
                      }
                      className="flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium transition"
                    >
                      <Edit3 className="w-4 h-4" /> Edit Info
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Video Player Modal */}
      {selectedVideo && videoUrl && (
        <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 text-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div>
                <h3 className="font-bold text-base">{selectedVideo.title}</h3>
                <p className="text-xs text-slate-400">
                  {selectedVideo.subject} • {selectedVideo.grade}
                </p>
              </div>
              <button
                onClick={() => setSelectedVideo(null)}
                className="p-1.5 hover:bg-slate-800 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <video
              src={videoUrl}
              controls
              autoPlay
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}

      {/* Manual Metadata Editor Modal */}
      {editingVideo && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-lg">Edit Video Metadata</h3>
              <button
                type="button"
                onClick={() => setEditingVideo(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lesson Title
              </label>
              <input
                type="text"
                required
                value={editingVideo.title}
                onChange={(e) =>
                  setEditingVideo({ ...editingVideo, title: e.target.value })
                }
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  value={editingVideo.subject}
                  onChange={(e) =>
                    setEditingVideo({
                      ...editingVideo,
                      subject: e.target.value,
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Grade / Level
                </label>
                <input
                  type="text"
                  value={editingVideo.grade}
                  onChange={(e) =>
                    setEditingVideo({ ...editingVideo, grade: e.target.value })
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Summary / Learning Objectives
              </label>
              <textarea
                rows="3"
                value={editingVideo.description}
                onChange={(e) =>
                  setEditingVideo({
                    ...editingVideo,
                    description: e.target.value,
                  })
                }
                placeholder="What will students learn in this video?"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={editingVideo.tagsString}
                onChange={(e) =>
                  setEditingVideo({
                    ...editingVideo,
                    tagsString: e.target.value,
                    tags: e.target.value
                      .split(",")
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="e.g., exam-prep, lab-demo, chapter-4"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingVideo(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg"
              >
                Save Metadata
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
