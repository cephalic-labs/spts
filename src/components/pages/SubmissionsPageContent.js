"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/AuthContext";
import { databases, client, ID } from "@/lib/appwrite";
import { Storage } from "appwrite";
import { DB_CONFIG, DEPARTMENTS_LIST } from "@/lib/dbConfig";
import { getStudentByAppwriteUserId, getStudentByEmail, getStudentsByIds } from "@/lib/services/studentService";
import { getStudentEventParticipations, getEventParticipations } from "@/lib/services/eventParticipationService";
import { getEventsByIds, getEvents } from "@/lib/services/eventService";
import { Icons } from "@/components/layout";

const storage = new Storage(client);
const BUCKET_ID = "sece-spts";

export default function SubmissionsPageContent({ role }) {
    const { user } = useAuth();
    const [activeTab, setActiveTab] = useState("submit");
    const [studentProfile, setStudentProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const [submitLoading, setSubmitLoading] = useState(false);
    const [message, setMessage] = useState(null);
    
    // Student specific states
    const [participatedEvents, setParticipatedEvents] = useState([]);
    const [myParticipations, setMyParticipations] = useState([]);
    const [selectedEventId, setSelectedEventId] = useState("");
    const [certificateFile, setCertificateFile] = useState(null);
    const [geoTagImageFile, setGeoTagImageFile] = useState(null);
    const [hasPrize, setHasPrize] = useState(false);
    const [prizePosition, setPrizePosition] = useState("");
    const [prizeDescription, setPrizeDescription] = useState("");

    // Faculty/Admin specific states
    const [allSubmissions, setAllSubmissions] = useState([]);
    const [eventsMap, setEventsMap] = useState({});
    const [studentsMap, setStudentsMap] = useState({});
    const [filterDept, setFilterDept] = useState("");
    const [filterEvent, setFilterEvent] = useState("");
    const [eventsList, setEventsList] = useState([]);

    useEffect(() => {
        initPage();
    }, [user, role]);

    async function initPage() {
        try {
            setLoading(true);
            setMessage(null);
            
            if (role === "student") {
                // Get student profile
                let profile = null;
                if (user?.$id) {
                    profile = await getStudentByAppwriteUserId(user.$id).catch(() => null);
                }
                if (!profile && user?.email) {
                    profile = await getStudentByEmail(user.email).catch(() => null);
                }
                
                if (profile) {
                    setStudentProfile(profile);
                    // Load student's participations where status is "participated"
                    await loadStudentSubmissions(profile.$id);
                } else {
                    setMessage({ type: "error", text: "Student profile not found. Contact administrator." });
                }
            } else {
                // Admin/Faculty overview
                setActiveTab("overview");
                await loadAllSubmissions();
            }
        } catch (error) {
            console.error("Error initializing page:", error);
            setMessage({ type: "error", text: "Failed to initialize page." });
        } finally {
            setLoading(false);
        }
    }

    async function loadStudentSubmissions(studentId) {
        try {
            const res = await getStudentEventParticipations(studentId);
            const participations = res.documents || [];
            
            // Filter only completed participations (status = 'participated')
            const completed = participations.filter(p => p.status === "participated");
            setMyParticipations(completed);

            if (completed.length > 0) {
                const eventIds = completed.map(p => p.event_id);
                const events = await getEventsByIds(eventIds);
                setParticipatedEvents(events);
            } else {
                setParticipatedEvents([]);
            }
        } catch (error) {
            console.error("Error loading submissions:", error);
        }
    }

    async function loadAllSubmissions() {
        try {
            // Load participations that have either a certificate or a geo-tag image
            // We fetch up to 100 recent ones
            const res = await getEventParticipations({ status: "participated" }, 100);
            const docs = res.documents || [];
            
            // Filter only the ones that have files or prize info submitted
            const submissionsWithData = docs.filter(p => p.certificate_id || p.geo_tag_image_id || p.has_prize);
            setAllSubmissions(submissionsWithData);

            // Fetch event names
            const eventIds = [...new Set(submissionsWithData.map(s => s.event_id))];
            if (eventIds.length > 0) {
                const events = await getEventsByIds(eventIds);
                const evMap = {};
                events.forEach(e => {
                    evMap[e.$id] = e;
                });
                setEventsMap(evMap);
            }

            // Fetch student names
            const studentIds = [...new Set(submissionsWithData.map(s => s.student_id))];
            if (studentIds.length > 0) {
                const students = await getStudentsByIds(studentIds);
                const studMap = {};
                students.forEach(s => {
                    studMap[s.$id] = s;
                });
                setStudentsMap(studMap);
            }

            // Fetch all events for the filters
            const allEventsRes = await getEvents(100);
            setEventsList(allEventsRes.documents || []);

        } catch (error) {
            console.error("Error loading all submissions:", error);
        }
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (!selectedEventId) {
            setMessage({ type: "error", text: "Please select an event." });
            return;
        }
        if (!certificateFile && !geoTagImageFile) {
            setMessage({ type: "error", text: "Please upload at least a certificate or a geo-tagged image." });
            return;
        }

        try {
            setSubmitLoading(true);
            setMessage(null);

            // Find existing participation record
            const partRecord = myParticipations.find(p => p.event_id === selectedEventId);
            if (!partRecord) {
                setMessage({ type: "error", text: "Invalid event selected." });
                return;
            }

            let certId = partRecord.certificate_id || null;
            let geoId = partRecord.geo_tag_image_id || null;

            // Upload Certificate
            if (certificateFile) {
                // If there's an existing certificate file, delete it first (optional, clean up)
                if (certId) {
                    await storage.deleteFile(BUCKET_ID, certId).catch(() => null);
                }
                const res = await storage.createFile(BUCKET_ID, ID.unique(), certificateFile);
                certId = res.$id;
            }

            // Upload Geo-Tagged Image
            if (geoTagImageFile) {
                if (geoId) {
                    await storage.deleteFile(BUCKET_ID, geoId).catch(() => null);
                }
                const res = await storage.createFile(BUCKET_ID, ID.unique(), geoTagImageFile);
                geoId = res.$id;
            }

            // Update database document
            await databases.updateDocument(
                DB_CONFIG.DATABASE_ID,
                DB_CONFIG.COLLECTIONS.EVENT_PARTICIPATIONS,
                partRecord.$id,
                {
                    certificate_id: certId,
                    geo_tag_image_id: geoId,
                    has_prize: hasPrize,
                    prize_details: hasPrize ? `${prizePosition}: ${prizeDescription}`.trim() : ""
                }
            );

            setMessage({ type: "success", text: "Proof of participation submitted successfully!" });
            
            // Clear inputs
            setSelectedEventId("");
            setCertificateFile(null);
            setGeoTagImageFile(null);
            setHasPrize(false);
            setPrizePosition("");
            setPrizeDescription("");

            // Reload submissions
            if (studentProfile) {
                await loadStudentSubmissions(studentProfile.$id);
            }
        } catch (error) {
            console.error("Submit error:", error);
            setMessage({ type: "error", text: "Failed to submit proof. Please try again." });
        } finally {
            setSubmitLoading(false);
        }
    }

    function viewFile(fileId) {
        if (!fileId) return;
        const fileUrl = storage.getFileView(BUCKET_ID, fileId);
        window.open(fileUrl, "_blank");
    }

    const filteredSubmissions = allSubmissions.filter(sub => {
        const student = studentsMap[sub.student_id];
        if (filterDept && student?.department !== filterDept) return false;
        if (filterEvent && sub.event_id !== filterEvent) return false;
        return true;
    });

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#1E2761] border-t-transparent"></div>
            </div>
        );
    }

    return (
        <div className="p-1 sm:p-4 max-w-6xl mx-auto">
            {/* Header */}
            <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-[#1E2761]">Proof Submissions</h1>
                    <p className="text-sm text-gray-500 mt-1">
                        {role === "student"
                            ? "Submit your certificates, geo-tagged images and prize details for completed events."
                            : "View and verify student proof of participations and prize details."}
                    </p>
                </div>
            </div>

            {/* Notification messages */}
            {message && (
                <div className={`mb-6 p-4 rounded-xl text-sm font-semibold flex items-center gap-3 ${
                    message.type === "success" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-red-50 text-red-800 border border-red-200"
                }`}>
                    {message.type === "success" ? <Icons.CheckCircle className="w-5 h-5" /> : <Icons.Warning className="w-5 h-5" />}
                    <span>{message.text}</span>
                </div>
            )}

            {role === "student" ? (
                <>
                    {/* Tabs */}
                    <div className="mb-6 border-b border-gray-200">
                        <div className="flex gap-6">
                            <button
                                onClick={() => setActiveTab("submit")}
                                className={`pb-3 text-sm font-semibold transition-colors relative ${
                                    activeTab === "submit"
                                        ? "text-[#1E2761] border-b-2 border-[#1E2761]"
                                        : "text-gray-500 hover:text-gray-700"
                                }`}
                            >
                                Submit New Proof
                            </button>
                            <button
                                onClick={() => setActiveTab("history")}
                                className={`pb-3 text-sm font-semibold transition-colors relative ${
                                    activeTab === "history"
                                        ? "text-[#1E2761] border-b-2 border-[#1E2761]"
                                        : "text-gray-500 hover:text-gray-700"
                                }`}
                            >
                                My Submitted Proofs
                            </button>
                        </div>
                    </div>

                    {activeTab === "submit" ? (
                        <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm max-w-xl">
                            <h2 className="text-lg font-bold text-[#1E2761] mb-6">Participation Submission Form</h2>
                            <form onSubmit={handleSubmit} className="space-y-6">
                                {/* Event selection */}
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 mb-2">Select Completed Event</label>
                                    <select
                                        required
                                        className="w-full rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                                        value={selectedEventId}
                                        onChange={(e) => setSelectedEventId(e.target.value)}
                                    >
                                        <option value="">-- Choose Event --</option>
                                        {participatedEvents.map(event => {
                                            const record = myParticipations.find(p => p.event_id === event.$id);
                                            const isSubmitted = record?.certificate_id || record?.geo_tag_image_id;
                                            return (
                                                <option key={event.$id} value={event.$id}>
                                                    {event.event_name} {isSubmitted ? "(Resubmit)" : ""}
                                                </option>
                                            );
                                        })}
                                    </select>
                                    <p className="text-xs text-gray-400 mt-1">
                                        Only events you participated in and marked as completed are shown.
                                    </p>
                                </div>

                                {/* Files upload */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-sm font-bold text-gray-700 mb-2">Certificate (PDF or Image)</label>
                                        <input
                                            type="file"
                                            accept="image/*,application/pdf"
                                            className="w-full text-xs text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#1E2761]/10 file:text-[#1E2761] hover:file:bg-[#1E2761]/20"
                                            onChange={(e) => setCertificateFile(e.target.files[0])}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-gray-700 mb-2">Geo-Tagged Image (Image Only)</label>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="w-full text-xs text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#1E2761]/10 file:text-[#1E2761] hover:file:bg-[#1E2761]/20"
                                            onChange={(e) => setGeoTagImageFile(e.target.files[0])}
                                        />
                                    </div>
                                </div>

                                {/* Prize Winning details */}
                                <div className="pt-2 border-t border-gray-100">
                                    <label className="flex items-center gap-2 cursor-pointer mb-4">
                                        <input
                                            type="checkbox"
                                            className="rounded border-gray-300 text-[#1E2761] focus:ring-[#1E2761]/20"
                                            checked={hasPrize}
                                            onChange={(e) => setHasPrize(e.target.checked)}
                                        />
                                        <span className="text-sm font-bold text-gray-700">Did you win a prize in this event?</span>
                                    </label>

                                    {hasPrize && (
                                        <div className="space-y-4 bg-gray-50 p-4 rounded-xl border border-gray-100">
                                            <div>
                                                <label className="block text-xs font-bold text-gray-700 mb-1">Prize Position</label>
                                                <input
                                                    type="text"
                                                    required={hasPrize}
                                                    placeholder="e.g. 1st Place, 1st Runner-Up"
                                                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                                                    value={prizePosition}
                                                    onChange={(e) => setPrizePosition(e.target.value)}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-bold text-gray-700 mb-1">Prize Description</label>
                                                <textarea
                                                    placeholder="Describe the prize (e.g. Cash prize of Rs 5000, Shield, etc.)"
                                                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                                                    rows={2}
                                                    value={prizeDescription}
                                                    onChange={(e) => setPrizeDescription(e.target.value)}
                                                ></textarea>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <button
                                    type="submit"
                                    disabled={submitLoading}
                                    className="w-full py-2.5 rounded-xl bg-[#1E2761] hover:bg-[#2c377a] text-white font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                                >
                                    {submitLoading ? (
                                        <>
                                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                                            Submitting Proof...
                                        </>
                                    ) : "Submit Proof"}
                                </button>
                            </form>
                        </div>
                    ) : (
                        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
                            {myParticipations.filter(p => p.certificate_id || p.geo_tag_image_id).length === 0 ? (
                                <div className="p-12 text-center">
                                    <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-400">
                                        <Icons.Certificate />
                                    </div>
                                    <h3 className="text-lg font-bold text-gray-700 mb-2">No Submitted Proofs</h3>
                                    <p className="text-gray-500">You haven't uploaded any certificate or geo-tagged image yet.</p>
                                </div>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full min-w-[700px]">
                                        <thead className="bg-[#F8F9FA] border-b border-gray-100">
                                            <tr>
                                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Event</th>
                                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Certificate</th>
                                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Geo-Tag Image</th>
                                                <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Prize Winning</th>
                                                <th className="px-6 py-4 text-right text-xs font-bold text-gray-500 uppercase">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {myParticipations.filter(p => p.certificate_id || p.geo_tag_image_id || p.has_prize).map(part => {
                                                const event = participatedEvents.find(e => e.$id === part.event_id);
                                                return (
                                                    <tr key={part.$id} className="hover:bg-gray-50 transition-colors">
                                                        <td className="px-6 py-4 text-sm font-bold text-gray-800">
                                                            {event?.event_name || "Unknown Event"}
                                                        </td>
                                                        <td className="px-6 py-4 text-sm text-gray-600">
                                                            {part.certificate_id ? (
                                                                <button
                                                                    onClick={() => viewFile(part.certificate_id)}
                                                                    className="text-indigo-600 font-semibold hover:underline flex items-center gap-1.5"
                                                                >
                                                                    <Icons.Attachment />
                                                                    View Certificate
                                                                </button>
                                                            ) : <span className="text-gray-400">None</span>}
                                                        </td>
                                                        <td className="px-6 py-4 text-sm text-gray-600">
                                                            {part.geo_tag_image_id ? (
                                                                <button
                                                                    onClick={() => viewFile(part.geo_tag_image_id)}
                                                                    className="text-indigo-600 font-semibold hover:underline flex items-center gap-1.5"
                                                                >
                                                                    <Icons.Attachment />
                                                                    View Geo-Tag
                                                                </button>
                                                            ) : <span className="text-gray-400">None</span>}
                                                        </td>
                                                        <td className="px-6 py-4 text-sm">
                                                            {part.has_prize ? (
                                                                <span className="inline-flex rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 text-xs font-bold uppercase tracking-wider">
                                                                    {part.prize_details}
                                                                </span>
                                                            ) : <span className="text-gray-400">No Prize</span>}
                                                        </td>
                                                        <td className="px-6 py-4 text-right">
                                                            <button
                                                                onClick={() => {
                                                                    setSelectedEventId(part.event_id);
                                                                    setHasPrize(part.has_prize);
                                                                    if (part.has_prize && part.prize_details) {
                                                                        const parts = part.prize_details.split(":");
                                                                        setPrizePosition(parts[0] || "");
                                                                        setPrizeDescription(parts.slice(1).join(":").trim() || "");
                                                                    }
                                                                    setActiveTab("submit");
                                                                }}
                                                                className="text-sm font-bold text-[#1E2761] hover:underline"
                                                            >
                                                                Edit Submission
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    )}
                </>
            ) : (
                <>
                    {/* Faculty Filters */}
                    <div className="mb-6 flex flex-wrap items-center gap-4 bg-gray-50 p-4 rounded-xl border border-gray-100">
                        {/* Department Filter */}
                        <div className="flex-1 min-w-[200px]">
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Department</label>
                            <select
                                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                                value={filterDept}
                                onChange={(e) => setFilterDept(e.target.value)}
                            >
                                <option value="">All Departments</option>
                                {DEPARTMENTS_LIST.map((dept) => (
                                    <option key={dept} value={dept}>{dept}</option>
                                ))}
                            </select>
                        </div>

                        {/* Event Filter */}
                        <div className="flex-1 min-w-[200px]">
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Event</label>
                            <select
                                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                                value={filterEvent}
                                onChange={(e) => setFilterEvent(e.target.value)}
                            >
                                <option value="">All Events</option>
                                {eventsList.map((event) => (
                                    <option key={event.$id} value={event.$id}>{event.event_name}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Faculty Overview Table */}
                    <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm">
                        {filteredSubmissions.length === 0 ? (
                            <div className="p-12 text-center">
                                <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-400">
                                    <Icons.Certificate />
                                </div>
                                <h3 className="text-lg font-bold text-gray-700 mb-2">No Submissions Found</h3>
                                <p className="text-gray-500">No student proof submissions matched your filters.</p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[800px]">
                                    <thead className="bg-[#F8F9FA] border-b border-gray-100">
                                        <tr>
                                            <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Student</th>
                                            <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Department</th>
                                            <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Event</th>
                                            <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Certificate</th>
                                            <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Geo-Tag Image</th>
                                            <th className="px-6 py-4 text-left text-xs font-bold text-gray-500 uppercase">Prize Winning</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {filteredSubmissions.map(part => {
                                            const student = studentsMap[part.student_id];
                                            const event = eventsMap[part.event_id];
                                            return (
                                                <tr key={part.$id} className="hover:bg-gray-50 transition-colors">
                                                    <td className="px-6 py-4">
                                                        <div className="text-sm font-bold text-gray-800">{student?.name || "Unknown Student"}</div>
                                                        <div className="text-xs text-gray-400">{student?.roll_no || ""}</div>
                                                    </td>
                                                    <td className="px-6 py-4 text-sm text-gray-600">
                                                        {student?.department || "N/A"}
                                                    </td>
                                                    <td className="px-6 py-4 text-sm font-medium text-gray-800">
                                                        {event?.event_name || "Unknown Event"}
                                                    </td>
                                                    <td className="px-6 py-4 text-sm">
                                                        {part.certificate_id ? (
                                                            <button
                                                                onClick={() => viewFile(part.certificate_id)}
                                                                className="text-indigo-600 font-semibold hover:underline flex items-center gap-1.5"
                                                            >
                                                                <Icons.Attachment />
                                                                View
                                                            </button>
                                                        ) : <span className="text-gray-400">None</span>}
                                                    </td>
                                                    <td className="px-6 py-4 text-sm">
                                                        {part.geo_tag_image_id ? (
                                                            <button
                                                                onClick={() => viewFile(part.geo_tag_image_id)}
                                                                className="text-indigo-600 font-semibold hover:underline flex items-center gap-1.5"
                                                            >
                                                                <Icons.Attachment />
                                                                View
                                                            </button>
                                                        ) : <span className="text-gray-400">None</span>}
                                                    </td>
                                                    <td className="px-6 py-4 text-sm font-bold">
                                                        {part.has_prize ? (
                                                            <span className="inline-flex rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 text-xs font-bold uppercase tracking-wider">
                                                                {part.prize_details}
                                                            </span>
                                                        ) : <span className="text-gray-400">No Prize</span>}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
