import { nanoid } from "nanoid";
import { supabase } from "../../../config/supabase.js";
import { doaRepository } from "../repositories/doaRepository.js";
import { doaSchema } from "../validator/schema.js";
import { PDFDocument } from "pdf-lib";
import sendSuccessResponse from "../../../utils/response.js";

const decodeFileName = (name) => {
  if (/[^\u0000-\u00FF]/.test(name)) return name;
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  return decoded.includes("\uFFFD") ? name : decoded;
};

const uploadPdfFiles = async (files) => {
  const filesData = [];

  for (const file of files) {
    const uniqueId = nanoid(8);
    const originalName = decodeFileName(file.originalname);
    const fileName = `doa/${Date.now()}-${uniqueId}.pdf`;

    const { error: uploadError } = await supabase.storage
      .from("catatan")
      .upload(fileName, file.buffer, { contentType: "application/pdf" });

    if (uploadError) throw uploadError;

    const { data: publicUrlData } = supabase.storage
      .from("catatan")
      .getPublicUrl(fileName);

    filesData.push({
      id: nanoid(16),
      file_url: publicUrlData.publicUrl,
      file_name: originalName,
    });
  }

  return filesData;
};

const deletePdfFiles = async (files) => {
  if (!files || files.length === 0) return;

  const paths = files
    .map((file) => file.file_url.split("/catatan/")[1])
    .filter(Boolean);

  if (paths.length > 0) {
    await supabase.storage.from("catatan").remove(paths);
  }
};

export const doaController = {
  getAllHandler: async (req, res, next) => {
    try {
      const data = await doaRepository.getAll(req.query.search || "");
      return sendSuccessResponse(res, data);
    } catch (err) {
      next(err);
    }
  },

  createHandler: async (req, res, next) => {
    try {
      if (!req.files || req.files.length === 0) {
        throw new Error("Minimal satu file PDF wajib diunggah");
      }

      const { error, value } = doaSchema.validate(req.body);
      if (error) throw new Error(error.message);

      const doaId = nanoid(16);
      const filesData = await uploadPdfFiles(req.files);

      const data = await doaRepository.create(
        { id: doaId, ...value },
        filesData,
      );
      return sendSuccessResponse(
        res,
        data,
        "Doa beserta file berhasil dibuat",
        201,
      );
    } catch (err) {
      next(err);
    }
  },

  deleteHandler: async (req, res, next) => {
    try {
      const { id } = req.params;
      const { username, password } = req.body;

      const existingDoa = await doaRepository.getById(id);
      if (!existingDoa) throw new Error("Doa tidak ditemukan");
      if (
        existingDoa.username !== username ||
        existingDoa.password !== password
      ) {
        throw new Error("Username atau password salah");
      }

      const { filesToUnlink } = await doaRepository.delete(id);
      await deletePdfFiles(filesToUnlink);

      return sendSuccessResponse(
        res,
        null,
        "Doa beserta file berhasil dihapus",
      );
    } catch (err) {
      next(err);
    }
  },

  updateHandler: async (req, res, next) => {
    try {
      const { id } = req.params;
      const { username, password } = req.body;

      const { error, value } = doaSchema.validate(req.body);
      if (error) throw new Error(error.message);

      const existingDoa = await doaRepository.getById(id);
      if (!existingDoa) throw new Error("Doa tidak ditemukan");
      if (
        existingDoa.username !== username ||
        existingDoa.password !== password
      ) {
        throw new Error("Username atau password salah");
      }

      const filesData =
        req.files && req.files.length > 0
          ? await uploadPdfFiles(req.files)
          : [];

      const { updatedDoa, oldFilesToUnlink } = await doaRepository.update(
        id,
        value,
        filesData,
      );

      await deletePdfFiles(oldFilesToUnlink);

      return sendSuccessResponse(res, updatedDoa, "Doa berhasil diperbarui");
    } catch (err) {
      next(err);
    }
  },

  streamPdf: async (req, res) => {
    try {
      const { fileId } = req.params;
      const fileData = await doaRepository.getFileById(fileId);

      if (!fileData) {
        return res.status(404).json({ message: "File tidak ditemukan" });
      }

      const response = await fetch(fileData.file_url);
      if (!response.ok) throw new Error("Gagal mengambil file dari storage");

      const buffer = await response.arrayBuffer();
      const originalName = decodeFileName(fileData.file_name);
      const titleName = originalName.replace(/\.pdf$/i, "");

      let pdfBytes = Buffer.from(buffer);
      try {
        const pdfDoc = await PDFDocument.load(pdfBytes, {
          ignoreEncryption: true,
        });
        pdfDoc.setTitle(titleName);
        pdfBytes = Buffer.from(await pdfDoc.save());
      } catch {
        // Gunakan buffer asli jika file PDF terenkripsi ketat
      }

      const safeAsciiBase = titleName.replace(/[^\x20-\x7E]/g, "").trim();
      const asciiFallback = safeAsciiBase
        ? `${safeAsciiBase}.pdf`
        : "document.pdf";
      const encodedUtf8Name = encodeURIComponent(originalName);

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8Name}`,
      );

      res.send(pdfBytes);
    } catch (error) {
      res.status(500).json({ message: error.message });
    }
  },
};
