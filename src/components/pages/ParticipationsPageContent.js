"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/lib/AuthContext";
import { getEventParticipations } from "@/lib/services/eventParticipationService";
import { getEvents, getEventsByIds } from "@/lib/services/eventService";
import { getStudentsByIds, getStudentsByAppwriteUserIds, getStudents } from "@/lib/services/studentService";
import { Icons } from "@/components/layout";
import Pagination from "@/components/ui/Pagination";
import { DEPARTMENTS_LIST } from "@/lib/dbConfig";
import { usePaginatedData } from "@/lib/hooks/usePaginatedData";
import { client } from "@/lib/appwrite";
import { Storage } from "appwrite";

const storage = new Storage(client);
const BUCKET_ID = "sece-spts";

// Chart.js imports
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    BarElement,
    Title,
    Tooltip,
    Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';

ChartJS.register(
    CategoryScale,
    LinearScale,
    BarElement,
    Title,
    Tooltip,
    Legend
);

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

    // Leaderboard State
    const [activeTab, setActiveTab] = useState("list");
    const [leaderboardSubTab, setLeaderboardSubTab] = useState("performers");
    const [leaderboardData, setLeaderboardData] = useState(null);
    const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);
    const [leaderboardDeptFilter, setLeaderboardDeptFilter] = useState("All");
 
    // Fetch and aggregate Leaderboard data
    const fetchLeaderboardData = async () => {
        setLoadingLeaderboard(true);
        try {
            // 1. Fetch all completed participations in parallel batches (status = participated)
            const limit = 100;
            const firstPartRes = await getEventParticipations({ status: "participated" }, limit, 0);
            let allDocs = [...(firstPartRes.documents || [])];
            const totalParts = firstPartRes.total || 0;
            
            if (totalParts > limit) {
                const partPromises = [];
                for (let offset = limit; offset < Math.min(totalParts, 5000); offset += limit) {
                    partPromises.push(getEventParticipations({ status: "participated" }, limit, offset));
                }
                const partResults = await Promise.all(partPromises);
                partResults.forEach(res => {
                    allDocs = [...allDocs, ...(res.documents || [])];
                });
            }
 
            // 2. Fetch all students in parallel batches to calculate nil participations
            const studentLimit = 100;
            const firstStudentRes = await getStudents({}, studentLimit, 0);
            let allStudents = [...(firstStudentRes.documents || [])];
            const totalStudents = firstStudentRes.total || 0;

            if (totalStudents > studentLimit) {
                const studentPromises = [];
                for (let offset = studentLimit; offset < Math.min(totalStudents, 5000); offset += studentLimit) {
                    studentPromises.push(getStudents({}, studentLimit, offset));
                }
                const studentResults = await Promise.all(studentPromises);
                studentResults.forEach(res => {
                    allStudents = [...allStudents, ...(res.documents || [])];
                });
            }
 
            const localStudentMap = {};
            allStudents.forEach(s => {
                localStudentMap[s.$id] = s;
                if (s.appwrite_user_id) {
                    localStudentMap[s.appwrite_user_id] = s;
                }
            });
 
            // Group by department and section for chart
            const deptSectionCounts = {};
            DEPARTMENTS_LIST.forEach(dept => {
                deptSectionCounts[dept] = { A: 0, B: 0, C: 0, D: 0, Other: 0 };
            });
 
            const studentCounts = {};
            const studentPrizes = {};
 
            allDocs.forEach(part => {
                const student = localStudentMap[part.student_id];
                if (student) {
                    const dept = student.department;
                    const section = student.section || "Other";
                    if (deptSectionCounts[dept]) {
                        if (deptSectionCounts[dept][section] !== undefined) {
                            deptSectionCounts[dept][section]++;
                        } else {
                            deptSectionCounts[dept]["Other"]++;
                        }
                    }
 
                    const studentId = student.$id;
                    studentCounts[studentId] = (studentCounts[studentId] || 0) + 1;
                    if (part.has_prize) {
                        studentPrizes[studentId] = (studentPrizes[studentId] || 0) + 1;
                    }
                }
            });
 
            const transformStudentData = (student, count) => ({
                id: student.$id,
                count,
                name: student.name || "Unknown Student",
                rollNo: student.roll_no || "N/A",
                regNo: student.student_register_no || "N/A",
                department: student.department || "N/A",
                year: student.year || "N/A",
                section: student.section || "",
                email: student.email || "",
            });

            // 1. Top 10 Active Performers (participation count)
            const activeRankings = allStudents
                .map(s => transformStudentData(s, studentCounts[s.$id] || 0))
                .sort((a, b) => b.count - a.count);
 
            // 2. Top 10 Achievers (prizes won)
            const achieverRankings = allStudents
                .map(s => transformStudentData(s, studentPrizes[s.$id] || 0))
                .sort((a, b) => b.count - a.count);
 
            // 3. Nil Participations (students with 0 participation count)
            const nilParticipations = allStudents
                .map(s => transformStudentData(s, studentCounts[s.$id] || 0))
                .filter(r => r.count === 0);
 
            setLeaderboardData({
                deptSectionCounts,
                activeRankings,
                achieverRankings,
                nilParticipations
            });
        } catch (error) {
            console.error("Failed to load leaderboard data:", error);
        } finally {
            setLoadingLeaderboard(false);
        }
    };
 
    useEffect(() => {
        if (activeTab === "leaderboard" && !leaderboardData) {
            fetchLeaderboardData();
        }
    }, [activeTab, leaderboardData]);

    const getChartData = () => {
        if (!leaderboardData) return { labels: [], datasets: [] };
        
        const labels = DEPARTMENTS_LIST;
        const sections = ["A", "B", "C", "D", "Other"];
        const sectionColors = {
            A: "rgba(16, 185, 129, 0.8)", // Emerald
            B: "rgba(79, 70, 229, 0.8)",  // Indigo
            C: "rgba(245, 158, 11, 0.8)",  // Amber
            D: "rgba(244, 63, 94, 0.8)",   // Rose
            Other: "rgba(100, 116, 139, 0.8)" // Slate
        };
        const sectionBorderColors = {
            A: "#10B981",
            B: "#4F46E5",
            C: "#F59E0B",
            D: "#F43F5E",
            Other: "#64748B"
        };

        const datasets = sections.map(sec => {
            const data = labels.map(dept => {
                return leaderboardData?.deptSectionCounts?.[dept]?.[sec] || 0;
            });
            return {
                label: sec === "Other" ? "Other Sections" : `Section ${sec}`,
                data,
                backgroundColor: sectionColors[sec],
                borderColor: sectionBorderColors[sec],
                borderWidth: 1,
                borderRadius: 4,
            };
        });

        return { labels, datasets };
    };

    const getFilteredLeaderboardData = () => {
        if (!leaderboardData) return [];
        let list = [];
        if (leaderboardSubTab === "performers") {
            list = leaderboardData.activeRankings;
        } else if (leaderboardSubTab === "achievers") {
            list = leaderboardData.achieverRankings.filter(r => r.count > 0);
        } else if (leaderboardSubTab === "nil") {
            list = leaderboardData.nilParticipations;
        }

        if (leaderboardDeptFilter !== "All") {
            list = list.filter(r => r.department === leaderboardDeptFilter);
        }
        if (leaderboardSubTab === "nil") {
            return list;
        }
        return list.slice(0, 10);
    };

    const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'top',
                labels: {
                    usePointStyle: true,
                    font: { family: 'Inter', size: 12 }
                }
            },
            tooltip: {
                backgroundColor: '#1E293B',
                padding: 10,
                cornerRadius: 8
            }
        },
        scales: {
            x: {
                grid: { display: false }
            },
            y: {
                grid: { color: '#F1F5F9' },
                beginAtZero: true,
                ticks: { precision: 0 }
            }
        }
    };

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

            {/* Tabs */}
            <div className="mb-6 border-b border-gray-200">
                <div className="flex gap-6">
                    <button
                        onClick={() => setActiveTab("list")}
                        className={`pb-3 text-sm font-semibold transition-colors relative ${
                            activeTab === "list"
                                ? "text-[#1E2761] border-b-2 border-[#1E2761]"
                                : "text-gray-500 hover:text-gray-700"
                        }`}
                    >
                        Participations List
                    </button>
                    <button
                        onClick={() => setActiveTab("leaderboard")}
                        className={`pb-3 text-sm font-semibold transition-colors relative ${
                            activeTab === "leaderboard"
                                ? "text-[#1E2761] border-b-2 border-[#1E2761]"
                                : "text-gray-500 hover:text-gray-700"
                        }`}
                    >
                        Leaderboard
                    </button>
                </div>
            </div>

            {activeTab === "list" ? (
                <>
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
                                                Certificate / Geo-Tag
                                            </th>
                                            <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                Prize
                                            </th>
                                            <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                Date
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {participations.map((part) => {
                                            const student = getStudentInfo(part.student_id);
                                            const viewFile = (fileId) => {
                                                if (!fileId) return;
                                                const url = storage.getFileView(BUCKET_ID, fileId);
                                                window.open(url, "_blank");
                                            };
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
                                                    <td className="px-6 py-4 text-xs font-semibold">
                                                        <div className="flex flex-col gap-1 text-[11px]">
                                                            {part.certificate_id ? (
                                                                <button
                                                                    onClick={() => viewFile(part.certificate_id)}
                                                                    className="text-indigo-600 hover:underline text-left font-bold"
                                                                >
                                                                    📜 Certificate
                                                                </button>
                                                            ) : null}
                                                            {part.geo_tag_image_id ? (
                                                                <button
                                                                    onClick={() => viewFile(part.geo_tag_image_id)}
                                                                    className="text-indigo-600 hover:underline text-left font-bold"
                                                                >
                                                                    📍 Geo-Tag Image
                                                                </button>
                                                            ) : null}
                                                            {!part.certificate_id && !part.geo_tag_image_id ? (
                                                                <span className="text-gray-400 font-normal">None</span>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4 text-xs font-black uppercase tracking-wider">
                                                        {part.has_prize ? (
                                                            <span className="inline-flex rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 text-[10px] font-bold">
                                                                {part.prize_details}
                                                            </span>
                                                        ) : (
                                                            <span className="text-gray-400 font-normal">No Prize</span>
                                                        )}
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
                </>
            ) : (
                <div className="space-y-6">
                    {loadingLeaderboard ? (
                        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-gray-100 shadow-sm">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#1E2761] border-t-transparent mb-4"></div>
                            <p className="text-sm text-gray-500">Aggregating participation data and generating stats...</p>
                        </div>
                    ) : !leaderboardData ? (
                        <div className="p-12 text-center bg-white rounded-2xl border border-gray-100 shadow-sm">
                            <h3 className="mb-2 text-lg font-bold text-gray-700">Failed to load leaderboard</h3>
                            <button
                                onClick={fetchLeaderboardData}
                                className="mt-4 rounded-lg bg-[#1E2761] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E2761]/90"
                            >
                                Retry
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* Bar Chart Section */}
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                                <div className="mb-6 flex justify-between items-center">
                                    <div>
                                        <h2 className="text-lg font-bold text-gray-800">Participation Analytics</h2>
                                        <p className="text-sm text-gray-500 mt-1">Total participations grouped by Department and Section</p>
                                    </div>
                                    <button
                                        onClick={fetchLeaderboardData}
                                        className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                                    >
                                        Refresh Data
                                    </button>
                                </div>
                                <div className="h-[350px] w-full">
                                    <Bar data={getChartData()} options={chartOptions} />
                                </div>
                            </div>

                            {/* Top Students Section */}
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                                <div className="p-6 border-b border-gray-100 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h2 className="text-lg font-bold text-gray-800">Student Leaderboards</h2>
                                        <p className="text-sm text-gray-500 mt-1">Aggregated statistics based on active participation, achievements, and nil participation.</p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className="text-xs font-semibold text-gray-500">Filter Department:</span>
                                        <select
                                            value={leaderboardDeptFilter}
                                            onChange={(e) => setLeaderboardDeptFilter(e.target.value)}
                                            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 focus:ring-2 focus:ring-[#1E2761]/20 focus:outline-none"
                                        >
                                            <option value="All">All Departments</option>
                                            {DEPARTMENTS_LIST.map(dept => (
                                                <option key={dept} value={dept}>{dept}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Sub Tabs */}
                                <div className="px-6 py-3 border-b border-gray-100 bg-gray-50 flex gap-4 flex-wrap">
                                    <button
                                        onClick={() => setLeaderboardSubTab("performers")}
                                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                                            leaderboardSubTab === "performers"
                                                ? "bg-[#1E2761] text-white"
                                                : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-100"
                                        }`}
                                    >
                                        Top 10 Performers
                                    </button>
                                    <button
                                        onClick={() => setLeaderboardSubTab("achievers")}
                                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                                            leaderboardSubTab === "achievers"
                                                ? "bg-[#1E2761] text-white"
                                                : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-100"
                                        }`}
                                    >
                                        Top 10 Achievers (Prizes)
                                    </button>
                                    <button
                                        onClick={() => setLeaderboardSubTab("nil")}
                                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                                            leaderboardSubTab === "nil"
                                                ? "bg-[#1E2761] text-white"
                                                : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-100"
                                        }`}
                                    >
                                        Nil Participation
                                    </button>
                                </div>

                                {getFilteredLeaderboardData().length === 0 ? (
                                    <div className="p-12 text-center">
                                        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400">
                                            <Icons.Clipboard />
                                        </div>
                                        <h3 className="mb-2 text-md font-bold text-gray-700">No Data Available</h3>
                                        <p className="text-xs text-gray-500">
                                            No student records matched this filter.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[700px]">
                                            <thead className="border-b border-gray-100 bg-[#F8F9FA]">
                                                {leaderboardSubTab !== "nil" ? (
                                                    <tr>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase w-20">
                                                            Rank
                                                        </th>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                            Student Name
                                                        </th>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                            Reg No / Roll No
                                                        </th>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                            Department / Year
                                                        </th>
                                                        <th className="px-6 py-4 text-center text-xs font-bold tracking-wider text-gray-500 uppercase w-32">
                                                            {leaderboardSubTab === "performers" ? "Participations" : "Prizes Won"}
                                                        </th>
                                                    </tr>
                                                ) : (
                                                    <tr>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                            Student Name
                                                        </th>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                            Reg No / Roll No
                                                        </th>
                                                        <th className="px-6 py-4 text-left text-xs font-bold tracking-wider text-gray-500 uppercase">
                                                            Department / Year
                                                        </th>
                                                        <th className="px-6 py-4 text-center text-xs font-bold tracking-wider text-gray-500 uppercase w-32">
                                                            Status
                                                        </th>
                                                    </tr>
                                                )}
                                            </thead>
                                            <tbody className="divide-y divide-gray-50">
                                                {getFilteredLeaderboardData().map((rank, index) => {
                                                    const rankNum = index + 1;
                                                    let rankBadge = null;
                                                    if (rankNum === 1) {
                                                        rankBadge = <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-100 text-amber-700 font-extrabold text-xs">1</span>;
                                                    } else if (rankNum === 2) {
                                                        rankBadge = <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-extrabold text-xs">2</span>;
                                                    } else if (rankNum === 3) {
                                                        rankBadge = <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-orange-100 text-orange-700 font-extrabold text-xs">3</span>;
                                                    } else {
                                                        rankBadge = <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-gray-100 text-gray-600 font-bold text-xs">{rankNum}</span>;
                                                    }
                                                    return (
                                                        <tr key={rank.id} className="transition-colors hover:bg-gray-50">
                                                            {leaderboardSubTab !== "nil" && (
                                                                <td className="px-6 py-4 text-center">
                                                                    {rankBadge}
                                                                </td>
                                                            )}
                                                            <td className="px-6 py-4">
                                                                <div className="text-sm font-bold text-gray-800">{rank.name}</div>
                                                                <div className="text-xs text-gray-400">{rank.email}</div>
                                                            </td>
                                                            <td className="px-6 py-4 text-sm font-medium text-gray-600">
                                                                <div>{rank.regNo}</div>
                                                                <div className="text-xs text-gray-400">{rank.rollNo}</div>
                                                            </td>
                                                            <td className="px-6 py-4 text-sm text-gray-600">
                                                                {rank.department} / {rank.year ? `${rank.year} Year` : ""}
                                                                {rank.section ? ` - ${rank.section}` : ""}
                                                            </td>
                                                            <td className="px-6 py-4 text-center">
                                                                {leaderboardSubTab !== "nil" ? (
                                                                    <span className={`inline-flex items-center justify-center px-3 py-1 rounded-full font-bold text-sm ${
                                                                        leaderboardSubTab === "performers"
                                                                            ? "bg-[#1E2761]/10 text-[#1E2761]"
                                                                            : "bg-amber-100 text-amber-800"
                                                                    }`}>
                                                                        {rank.count}
                                                                    </span>
                                                                ) : (
                                                                    <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-100 text-xs font-semibold">
                                                                        No Participations
                                                                    </span>
                                                                )}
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
            )}
        </div>
    );
}
