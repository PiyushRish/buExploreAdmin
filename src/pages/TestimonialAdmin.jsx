import React, { useEffect, useState } from "react";
import { MessageSquare, Plus, X, Trash2, Star, User, UploadCloud, Heart, Loader2, Search } from "lucide-react";
import { useCreateTestimonialMutation, useDeleteTestimonialMutation } from "../mutations/testimonialMutation.js";
import { useTestimonialsQuery } from "../queries/testimonialQueries.js";
import toast from "react-hot-toast";
import { validateMediaType } from "../utils/validators.js";
import UploadProgressBar from "../components/UploadProgressBar.jsx";
import { uploadMultipleFilesDirectToR2 } from "../utils/r2DirectUpload.js";
import PaginationControls from "../components/layout/PaginationControls.jsx";

const Testimonials = () => {
  const [showModal, setShowModal] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const { data, isLoading, isFetching } = useTestimonialsQuery({
    page,
    limit: pageSize,
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const [content, setContent] = useState("");
  const [photos, setPhotos] = useState([]);
  const [isUploadingR2, setIsUploadingR2] = useState(false);

  const addMutation = useCreateTestimonialMutation();
  const deleteMutation = useDeleteTestimonialMutation();

  const handleCreate = async () => {
    if (!content.trim()) return toast.error("Content is required");
    try {
      let uploadedAssets = [];
      if (photos.length > 0) {
        setIsUploadingR2(true);
        uploadedAssets = await uploadMultipleFilesDirectToR2(photos, "testimonials", "image");
      }

      addMutation.mutate({ content, photos: uploadedAssets }, {
        onSuccess: () => {
          toast.success("Testimonial saved!");
          setShowModal(false);
          setContent("");
          setPhotos([]);
          setIsUploadingR2(false);
        },
        onError: (err) => {
          setIsUploadingR2(false);
          toast.error(err?.response?.data?.message || "Failed to create testimonial");
        }
      });
    } catch (err) {
      setIsUploadingR2(false);
      toast.error(err?.response?.data?.message || err?.message || "Failed to upload images directly to Cloudflare R2");
    }
  };

  const handleDelete = (id) => {
    if (window.confirm("Are you sure you want to remove this testimonial?")) {
      deleteMutation.mutate(id, {
        onSuccess: () => toast.success("Testimonial removed successfully"),
        onError: (err) => toast.error(err?.response?.data?.message || "Failed to remove testimonial"),
      });
    }
  };

  const testimonials = data?.testimonials || data?.data || [];
  const total = data?.total ?? testimonials.length;
  const totalPages = Math.max(1, data?.pages ?? Math.ceil(total / pageSize));

  useEffect(() => {
    if (!isFetching && page > totalPages) setPage(totalPages);
  }, [isFetching, page, totalPages]);

  if (isLoading) return <div className="p-8 font-bold text-center text-gray-500">Loading Testimonials...</div>;

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-6 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex justify-between items-center bg-white p-5 rounded-2xl border shadow-sm">
          <div>
            <h1 className="text-2xl font-black text-gray-900">User Reviews & Testimonials</h1>
            <p className="text-xs text-gray-500">Manage tourist reviews and platform ratings</p>
          </div>
          <button onClick={() => setShowModal(true)} className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 hover:bg-blue-700 shadow-md">
            <Plus size={16} /> Add Testimonial
          </button>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <label className="relative block w-full sm:max-w-md">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search testimonial text, user name, or email..."
              className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-blue-400 focus:bg-white"
            />
          </label>
          <span className="text-xs font-semibold text-gray-500">
            {isFetching ? "Updating results…" : `${total.toLocaleString()} testimonials`}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {testimonials.map((t) => (
            <div key={t._id} className="bg-white p-6 rounded-2xl border shadow-lg flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-gray-900 flex items-center gap-2">
                    <User size={16} className="text-blue-600" /> {t.userName || t.user?.name || "Anonymous Tourist"}
                  </span>
                  <div className="flex text-yellow-400">
                    {Array.from({ length: t.rating || 5 }).map((_, i) => (
                      <Star key={i} size={12} className="fill-yellow-400" />
                    ))}
                  </div>
                </div>
                <p className="text-gray-600 text-sm italic leading-relaxed">"{t.content || t.comment}"</p>
                {t.photos && t.photos.length > 0 && (
                   <div className="flex gap-2 overflow-x-auto mt-2">
                     {t.photos.map((p, i) => (
                       <img key={i} src={p.url || p} alt="T" className="w-12 h-12 rounded object-cover border" />
                     ))}
                   </div>
                )}
              </div>

              <div className="pt-4 mt-4 border-t flex justify-between items-center text-[10px] text-gray-400 font-mono">
                <div className="flex items-center gap-3">
                  <span>{new Date(t.date || t.createdAt || Date.now()).toLocaleDateString()}</span>
                  <span className="flex items-center gap-1 text-pink-600 font-semibold text-xs">
                    <Heart size={13} className="fill-pink-500 text-pink-500" /> {t.likes || 0}
                  </span>
                </div>
                <button
                  onClick={() => handleDelete(t._id)}
                  disabled={deleteMutation.isPending}
                  className="text-xs font-bold text-red-600 flex items-center gap-1 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 size={14} /> Remove Review
                </button>
              </div>
            </div>
          ))}
        </div>
        {!isLoading && testimonials.length === 0 && (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center text-sm text-gray-500">
            {debouncedSearch ? "No testimonials match this search." : "No testimonials have been added yet."}
          </div>
        )}
        {!isLoading && total > 0 && (
          <PaginationControls
            page={page}
            pageSize={pageSize}
            total={total}
            isFetching={isFetching}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPage(1);
              setPageSize(size);
            }}
          />
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h2 className="text-xl font-bold">New Testimonial</h2>
              <button onClick={() => setShowModal(false)}><X size={20} /></button>
            </div>

            <textarea placeholder="Feedback Content *" value={content} onChange={(e) => setContent(e.target.value)} rows={4} className="w-full border p-2.5 rounded-xl text-sm resize-none" />

            <div className="border border-dashed p-4 rounded-xl text-center bg-gray-50 mt-3">
              <input type="file" multiple accept="image/*" id="tPhotos" onChange={(e) => {
                const files = Array.from(e.target.files).slice(0, 4);
                for (let f of files) {
                  const v = validateMediaType(f, 'image');
                  if (v !== true) return toast.error(v);
                }
                setPhotos(files);
              }} className="hidden" />
              <label htmlFor="tPhotos" className="cursor-pointer text-xs font-bold text-blue-600 flex flex-col items-center justify-center gap-2">
                <UploadCloud size={20} /> {photos.length > 0 ? `${photos.length} Photos Selected (Max 4)` : "Attach Optional Photos"}
              </label>
            </div>

            {(addMutation.isPending || isUploadingR2) && (
              <div className="mt-3">
                <UploadProgressBar isUploading={addMutation.isPending || isUploadingR2} />
              </div>
            )}

            <button
              onClick={handleCreate}
              disabled={addMutation.isPending || isUploadingR2}
              className="w-full bg-blue-600 hover:bg-blue-700 active:scale-98 text-white py-3 rounded-xl font-bold shadow-md mt-4 transition disabled:bg-blue-300 flex items-center justify-center gap-2 cursor-pointer"
            >
              {isUploadingR2 ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Uploading to Cloudflare R2...</span>
                </>
              ) : addMutation.isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Publishing Testimonial...</span>
                </>
              ) : (
                <span>Publish Testimonial</span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Testimonials;
