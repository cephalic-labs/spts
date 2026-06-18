"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/lib/AuthContext";
import { getEventParticipations } from "@/lib/services/eventParticipationService";
import { getEvents, getEventsByIds } from "@/lib/services/eventService";
import { getStudentsByIds, getStudentsByAppwriteUserIds } from "@/lib/services/studentService";
import { Icons } from "@/components/layout";
import Pagination from "@/components/ui/Pagination";
import { DEPARTMENTS_LIST } from "@/lib/dbConfig";
import { usePaginatedData } from "@/lib/hooks/usePaginatedData";

export default function ParticipationsPageContent({ role }) {
    const { user } = useAuth();
    const [filter, setFilter] = useState({
        event_id: "",
        department: "",
        year: "",
        section: "",
        search: "",
        searchType: "name",
    });

    const [eventsList, setEventsList] = useState([]);
    const [eventsMap, setEventsMap] = useState({});
    const [studentMap, setStudentMap] = useState({});
    const [loadingDetails, setLoadingDetails] = useState(false);

    // Use refs to avoid putting maps in the useCallback dependency array (preventing infinite loops)
    const studentMapRef = useRef({});
    const eventsMapRef = useRef({});

    useEffect(() => {
        studentMapRef.current = studentMap;
    }, [studentMap]);

    useEffect(() => {
        eventsMapRef.current = eventsMap;
    }, [eventsMap]);

    // Fetch all events for the filter dropdown
    useEffect(() => {
        async function loadEventsDropdown() {
            try {
                const res = await getEvents(100);
                const list = res.documents || [];
                setEventsList(list);

                const map = {};
                list.forEach(e => {
                    map[e.$id] = e;
                });
                setEventsMap(prev => {
                    const next = { ...prev, ...map };
                    eventsMapRef.current = next;
                    return next;
                });
            } catch (err) {
                console.error("Failed to load events for dropdown:", err);
            }
        }
        loadEventsDropdown();
    }, []);

    // Fetch participations using the paginated hook
    const fetchParticipations = useCallback(
        async (offset, limit) => {
            try {
                const res = await getEventParticipations(filter, limit, offset);
                const docs = res.documents || [];

                // Resolve missing student details and event details
                if (docs.length > 0) {
                    setLoadingDetails(true);
                    
                    // 1. Resolve student details
                    const studentIds = [...new Set(docs.map(d => d.student_id).filter(Boolean))];
                    const missingStudentIds = studentIds.filter(id => !studentMapRef.current[id]);

                    if (missingStudentIds.length > 0) {
                        try {
                            const newStudents = {};
                            const byDocId = await getStudentsByIds(missingStudentIds);
                            byDocId.forEach(s => {
                                newStudents[s.$id] = s;
                                if (s.appwrite_user_id) {
                                    newStudents[s.appwrite_user_id] = s;
                                }
                            });

                            const stillMissing = missingStudentIds.filter(id => !newStudents[id]);
                            if (stillMissing.length > 0) {
                                const byAppwriteId = await getStudentsByAppwriteUserIds(stillMissing, 100);
                                byAppwriteId.forEach(s => {
                                    newStudents[s.$id] = s;
                                    if (s.appwrite_user_id) {
                                        newStudents[s.appwrite_user_id] = s;
                                    }
                                });
                            }

                            setStudentMap(prev => {
                                const next = { ...prev, ...newStudents };
                                studentMapRef.current = next;
                                return next;
                            });
                        } catch (err) {
                            console.error("Error resolving student details:", err);
                        }
                    }

                    // 2. Resolve event details (in case they are not in dropdown list)
                    const eventIds = [...new Set(docs.map(d => d.event_id).filter(Boolean))];
                    const missingEventIds = eventIds.filter(id => !eventsMapRef.current[id]);

                    if (missingEventIds.length > 0) {
                        try {
                            const resolvedEvents = await getEventsByIds(missingEventIds);
                            const newEventMap = {};
                            resolvedEvents.forEach(e => {
                                newEventMap[e.$id] = e;
                            });
                            setEventsMap(prev => {
                                const next = { ...prev, ...newEventMap };
                                eventsMapRef.current = next;
                                return next;
                            });
                        } catch (err) {
                            console.error("Error resolving event details:", err);
                        }
                    }
                }
                return res;
            } catch (err) {
                console.error("Error in fetchParticipations:", err);
                return { documents: [], total: 0 };
            } finally {
                setLoadingDetails(false);
            }
        },
        [filter]
    );

    const {
        data: participations,
        total: totalParticipations,
        loading: paginatedLoading,
        currentPage,
        setCurrentPage,
    } = usePaginatedData(fetchParticipations, [filter]);

    const loading = paginatedLoading || loadingDetails;

    function getStudentInfo(studentId) {
        return studentMap[studentId] || {
            name: "Loading...",
            student_register_no: "Loading...",
            department: "N/A",
            year: "N/A",
            section: ""
        };
    }

    function getEventName(eventId) {
        return eventsMap[eventId]?.event_name || "Unknown Event";
    }

    return (
        <div>
            {/* Header */}
            <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-[#1E2761]">Event Participations</h1>
                    <p className="mt-1 text-sm text-gray-500">
                        View and filter all student event participation records
                    </p>
                </div>
            </div>

            {/* Filters & Search */}
            <div className="mb-6 flex flex-wrap items-center gap-4">
                {/* Search Input */}
                <div className="relative w-full sm:w-64">
                    <input
                        type="text"
                        placeholder={`Search by ${filter.searchType}...`}
                        className="w-full rounded-lg border border-gray-200 bg-white py-2 pr-4 pl-10 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                        value={filter.search}
                        onChange={(e) => setFilter(prev => ({ ...prev, search: e.target.value }))}
                    />
                    <div className="absolute top-1/2 left-3 -translate-y-1/2 text-gray-400">
                        <Icons.Search />
                    </div>
                </div>

                {/* Search Type Selector */}
                <select
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                    value={filter.searchType}
                    onChange={(e) =>
                        setFilter(prev => ({ ...prev, searchType: e.target.value, search: "" }))
                    }
                >
                    <option value="name">Name</option>
                    <option value="roll_no">Roll Number</option>
                </select>

                {/* Event Filter */}
                <select
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none max-w-xs"
                    value={filter.event_id}
                    onChange={(e) => setFilter(prev => ({ ...prev, event_id: e.target.value }))}
                >
                    <option value="">All Events</option>
                    {eventsList.map((event) => (
                        <option key={event.$id} value={event.$id}>
                            {event.event_name}
                        </option>
                    ))}
                </select>

                {/* Department Filter */}
                <select
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                    value={filter.department}
                    onChange={(e) => setFilter(prev => ({ ...prev, department: e.target.value }))}
                >
                    <option value="">All Departments</option>
                    {DEPARTMENTS_LIST.map((dept) => (
                        <option key={dept} value={dept}>
                            {dept}
                        </option>
                    ))}
                </select>

                {/* Year Filter */}
                <select
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                    value={filter.year}
                    onChange={(e) => setFilter(prev => ({ ...prev, year: e.target.value }))}
                >
                    <option value="">All Years</option>
                    <option value="1">1st Year</option>
                    <option value="2">2nd Year</option>
                    <option value="3">3rd Year</option>
                    <option value="4">4th Year</option>
                </select>

                {/* Section Filter */}
                <select
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                    value={filter.section}
                    onChange={(e) => setFilter(prev => ({ ...prev, section: e.target.value }))}
                >
                    <option value="">All Sections</option>
                    <option value="A">Section A</option>
                    <option value="B">Section B</option>
                    <option value="C">Section C</option>
                    <option value="D">Section D</option>
                </select>

                {/* Clear Filters Button */}
                {(filter.search || filter.event_id || filter.department || filter.year || filter.section) && (
                    <button
                        onClick={() => setFilter({
                            event_id: "",
                            department: "",
                            year: "",
                            section: "",
                            search: "",
                            searchType: "name",
                        })}
                        className="text-xs font-bold text-[#1E2761] hover:underline"
                    >
                        Clear All
                    </button>
                )}
            </div>

            {/* Table / List View */}
            <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                {loading && participations.length === 0 ? (
                    <div className="flex items-center justify-center py-20">
                        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#1E2761] border-t-transparent"></div>
                    </div>
                ) : participations.length === 0 ? (
                    <div className="p-12 text-center">
                        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 text-gray-400">
                            <Icons.Clipboard />
                        </div>
                        <h3 className="mb-2 text-lg font-bold text-gray-700">No Participations Found</h3>
                        <p className="text-gray-500">
                            Try adjusting your search criteria or filters.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[800px]">
                            <thead className="border-b border-gray-100 bg-[#F8F9FA]">
                                <tr>
                                    <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                        Reg No / Roll No
                                    </th>
                                    <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                        Student Name
                                    </th>
                                    <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                        Department/Year
                                    </th>
                                    <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                        Event Name
                                    </th>
                                    <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                        Status
                                    </th>
                                    <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                        Date
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {participations.map((part) => {
                                    const student = getStudentInfo(part.student_id);
                                    return (
                                        <tr key={part.$id} className="transition-colors hover:bg-gray-50">
                                            <td className="px-6 py-4 text-sm font-medium text-gray-600">
                                                <div>{student.student_register_no}</div>
                                                <div className="text-xs text-gray-400">{student.roll_no}</div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="text-sm font-bold text-gray-800">
                                                    {student.name}
                                                </div>
                                                <div className="text-xs text-gray-400">
                                                    {student.email || ""}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-sm text-gray-600">
                                                {student.department} / {student.year ? `${student.year} Year` : ""}
                                                {student.section ? ` - ${student.section}` : ""}
                                            </td>
                                            <td className="px-6 py-4 text-sm font-semibold text-gray-800">
                                                {getEventName(part.event_id)}
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${
                                                    part.status === "participated"
                                                        ? "bg-emerald-100 text-emerald-700"
                                                        : "bg-red-100 text-red-700"
                                                }`}>
                                                    {part.status}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-xs text-gray-400">
                                                {part.$createdAt ? new Date(part.$createdAt).toLocaleDateString() : "N/A"}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {participations.length > 0 && (
                    <Pagination
                        currentPage={currentPage}
                        totalItems={totalParticipations}
                        itemsPerPage={50}
                        onPageChange={setCurrentPage}
                    />
                )}
            </div>
        </div>
    );
}
