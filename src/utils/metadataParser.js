/**
 * Parses educational metadata automatically from file paths and filenames.
 * Supported filename pattern: Subject_Grade_Topic_Title.mp4
 * Example: Biology_Grade9_Cells_Mitosis_Overview.mp4
 * Also inspects parent folder names if structured in folders (e.g., /Science/Lesson1.mp4).
 */
export function parseAutoMetadata(file) {
  const rawName = file.name.replace(/\.[^/.]+$/, ""); // remove extension
  const pathParts = (file.webkitRelativePath || "").split("/").filter(Boolean);
  
  // Check if inside a subfolder on the USB drive (e.g., USB_Root/Mathematics/video.mp4)
  const parentFolder = pathParts.length > 2 ? pathParts[pathParts.length - 2] : null;

  // Split filename by underscores or hyphens
  const tokens = rawName.split(/[_-]+/).map((t) => t.trim()).filter(Boolean);

  let subject = parentFolder || "General";
  let grade = "All Levels";
  let moduleCode = "MOD-01";
  let cleanTitle = rawName.replace(/[_-]+/g, " ");

  if (tokens.length >= 3) {
    // Check if second token looks like a grade/level (e.g., Grade10, G10, Level2)
    const gradeMatch = tokens.find((t) => /^(grade|g|level|lvl|class)\s*\d+/i.test(t));
    
    if (gradeMatch) {
      grade = gradeMatch.replace(/([a-zA-Z]+)(\d+)/, "$1 $2");
      const gradeIdx = tokens.indexOf(gradeMatch);
      if (gradeIdx > 0) subject = tokens[0];
      
      // Remaining tokens form the title
      const remaining = tokens.slice(gradeIdx + 1);
      if (remaining.length > 0) {
        cleanTitle = remaining.join(" ");
      }
    } else {
      subject = tokens[0];
      moduleCode = tokens[1].toUpperCase();
      cleanTitle = tokens.slice(2).join(" ");
    }
  }

  return {
    id: `${file.name}_${file.size}`, // Unique fingerprint for the video file
    fileName: file.name,
    relativePath: file.webkitRelativePath || file.name,
    fileSizeMB: (file.size / (1024 * 1024)).toFixed(1),
    title: capitalizeWords(cleanTitle),
    subject: capitalizeWords(subject),
    grade: capitalizeWords(grade),
    moduleCode,
    description: "",
    tags: [],
    identificationSource: "auto", // 'auto' | 'manual' | 'manifest'
    fileObj: file, // Live reference to stream directly from USB
  };
}

function capitalizeWords(str) {
  return str.replace(/\b\w/g, (char) => char.toUpperCase());
}