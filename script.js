
const API_URL = "https://script.google.com/macros/s/AKfycbwbF6E8d94isaXYb6xYJsGrGdYRlih5BCkRddkaGJPFSOQN_nk3WTwe284Kh3L9V18_/exec";

let adminToken = "";
let activePage = "";
let accessMode = "";
let currentEmployee = null;
let currentProfile = null;
let searchTimer = null;

const $ = (id) => document.getElementById(id);

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#039;"
    })[char]);
}


// FAST API CACHE
const apiCache = new Map();
const pendingRequests = new Map();
const API_CACHE_TIME = 30 * 1000;

async function api(action, data = {}) {

    const cacheKey = JSON.stringify({ action, ...data });

    // Login response must never be cached
    const useCache = action !== "login";

    // Return cached data if still valid
    if (useCache) {
        const cached = apiCache.get(cacheKey);

        if (cached && Date.now() < cached.expiry) {
            return cached.value;
        }

        // Reuse an identical request already in progress
        if (pendingRequests.has(cacheKey)) {
            return pendingRequests.get(cacheKey);
        }
    }

    const request = (async () => {
        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify({ action, ...data })
        });

        if (!response.ok) {
            throw new Error("Server connection failed. Please try again.");
        }

        const result = await response.json();

        if (!result || result.success === false || result.error) {
            throw new Error(
                result?.message || result?.error || "API request failed"
            );
        }

        const value = result.data ?? result;

        if (useCache) {
            apiCache.set(cacheKey, {
                value,
                expiry: Date.now() + API_CACHE_TIME
            });
        }

        return value;
    })();

    if (useCache) {
        pendingRequests.set(cacheKey, request);
    }

    try {
        return await request;
    } finally {
        if (useCache) {
            pendingRequests.delete(cacheKey);
        }
    }
}


function showError(message) {
    alert(message);
}

function showApp(mode) {
    accessMode = mode;

    $("accessScreen")?.classList.add("hidden");
    $("pinModal")?.classList.add("hidden");
    $("app")?.classList.remove("hidden");

    if (mode === "public") {
        $("accessLabel").textContent = "PUBLIC ACCESS";
        document.querySelectorAll("[data-page]").forEach(button => {
            const page = button.dataset.page;
            button.style.display =
                ["attendance", "vacation"].includes(page) ? "" : "none";
        });
        openPage("attendance");
    } else {
        $("accessLabel").textContent = "ADMIN ACCESS";
        document.querySelectorAll("[data-page]").forEach(button => {
            button.style.display = "";
        });
        openPage("dashboard");
    }
}

async function loginWithPin() {
    const pin = $("pinInput").value.trim();

    if (!/^\d{4}$/.test(pin)) {
        $("pinError").textContent = "Please enter a valid 4-digit PIN.";
        return;
    }

    try {
        $("verifyPinBtn").disabled = true;
        const result = await api("login", { pin });

        if (!result.token) {
            throw new Error("PIN verification failed.");
        }

        adminToken = result.token;
        $("pinInput").value = "";
        $("pinError").textContent = "";
        showApp("admin");
    } catch (error) {
        $("pinError").textContent = error.message || "Incorrect PIN.";
    } finally {
        $("verifyPinBtn").disabled = false;
    }
}

function openPage(page) {
    if (accessMode === "public" &&
        !["attendance", "vacation"].includes(page)) {
        return;
    }

    activePage = page;

    document.querySelectorAll("[data-page]").forEach(button => {
        button.classList.toggle("active", button.dataset.page === page);
    });

    const titles = {
        dashboard: "Dashboard",
        manpower: "Manpower",
        staff: "Staff List",
        labour: "Labour",
        siteTracker: "Site Tracker",
        attendance: "Attendance",
        vacation: "Vacation Status",
        appliedVacation: "Applied Vacation"
    };

    $("pageTitle").textContent = titles[page] || "Dashboard";
    $("currentDate").textContent = new Date().toLocaleDateString("en-GB");

    // Clear previous page immediately
    $("pageContent").innerHTML = "";

    if (page === "dashboard") loadDashboard();
    else if (page === "attendance") showAttendancePage();
    else if (page === "vacation") loadVacation();
    else if (page === "appliedVacation") loadAppliedVacation();
    else if (page === "manpower") loadMasterList("manpower");
    else if (page === "staff") loadMasterList("staff");
    else if (page === "labour") loadMasterList("labour");
    else if (page === "siteTracker") loadSiteTracker();
}

function loading(message = "Loading...") {
    $("pageContent").innerHTML =
        `<div class="loading">${escapeHTML(message)}</div>`;
}

function showTable(headers, rows) {
    if (!rows || !rows.length) {
        return `<p class="empty-message">No records found.</p>`;
    }

    return `
      <div class="table-container">
        <table>
          <thead><tr>${headers.map(h =>
            `<th>${escapeHTML(h)}</th>`).join("")}</tr></thead>
          <tbody>
            ${rows.map(row => `<tr>${row.map(value =>
                `<td>${escapeHTML(value)}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>`;
}

function getArray(data, ...keys) {
    if (Array.isArray(data)) return data;
    for (const key of keys) {
        if (Array.isArray(data?.[key])) return data[key];
    }
    return [];
}

function employeeRow(employee) {
    return [
        employee.arcoId || employee.id || "",
        employee.name || "",
        employee.designation || employee.trade || "",
        employee.category || "",
        employee.site || ""
    ];
}


async function loadDashboard() {
    loading();

    try {
        const data = await api("dashboard", { token: adminToken });

        const transferred = getArray(data, "transferred");
        const vacation = getArray(data, "vacation");
        const emergency = getArray(data, "emergency");

        const cards = [
            ["Current Manpower", data.currentManpower ?? 0, "manpower"],
            ["Staff List", data.staffCount ?? getArray(data, "staff").length, "staff"],
            ["Labour", data.labourCount ?? getArray(data, "labour").length, "labour"],
            ["Transferred", transferred.length, "transferred"],
            ["Annual Leave", vacation.length, "vacation"],
            ["Emergency", emergency.length, "emergency"]
        ];

        $("pageContent").innerHTML = `
          <div class="dashboard-cards">
            ${cards.map(card => `
              <div class="dashboard-card" data-card-page="${card[2]}">
                <h3>${escapeHTML(card[0])}</h3>
                <div class="card-number">${escapeHTML(card[1])}</div>
              </div>
            `).join("")}
          </div>

          <div id="dashboardStatusList"></div>

          <h3>Trade-wise Site Tracker</h3>
          ${showTable(
              ["Trade", "Present", "Absent", "Total"],
              getArray(data, "trades", "tradeSummary").map(t => [
                  t.trade || t.designation || "",
                  t.present ?? 0,
                  t.absent ?? 0,
                  t.total ?? 0
              ])
          )}
        `;

        document.querySelectorAll("[data-card-page]").forEach(card => {
            card.addEventListener("click", () => {
                const type = card.dataset.cardPage;

                const lists = {
                    transferred: {
                        title: "Transferred Employees",
                        employees: transferred
                    },
                    vacation: {
                        title: "Annual Leave Employees",
                        employees: vacation
                    },
                    emergency: {
                        title: "Emergency Employees",
                        employees: emergency
                    }
                };

                if (lists[type]) {
                    const selected = lists[type];

                    $("dashboardStatusList").innerHTML = `
                      <div class="dashboard-status-list">
                        <h3>${escapeHTML(selected.title)}</h3>
                        ${selected.employees.length
                            ? showTable(
                                ["ARCO ID", "Name", "Trade", "Status"],
                                selected.employees.map(emp => [
                                    emp.arcoId || emp.id || "",
                                    emp.name || "",
                                    emp.designation || emp.trade || "",
                                    emp.status || ""
                                ])
                            )
                            : "<p>No employees found in this category.</p>"
                        }
                      </div>
                    `;

                    $("dashboardStatusList").scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                } else {
                    openPage(type);
                }
            });
        });

    } catch (error) {
        $("pageContent").innerHTML =
            `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}

function showAttendancePage() {
    $("pageContent").innerHTML = `
      <div class="search-area">
        <input id="employeeSearch" type="text"
          placeholder="Search ARCO ID or employee name..." autocomplete="off">
        <div id="searchResults"></div>
      </div>
      <div id="employeeProfile"></div>
    `;

    $("employeeSearch").addEventListener("input", event => {
        clearTimeout(searchTimer);
        const query = event.target.value.trim();

        if (query.length < 2) {
            $("searchResults").innerHTML = "";
            return;
        }

        searchTimer = setTimeout(() => searchEmployees(query), 300);
    });
}


async function searchEmployees(query) {
    $("searchResults").innerHTML = `
      <div class="search-loading">
        <span class="search-spinner"></span>
        Searching employees...
      </div>
    `;

    try {
        const data = await api("search", { query });
        const employees = getArray(data, "employees", "results");

        if (!employees.length) {
            $("searchResults").innerHTML = `
              <div class="empty-search">
                <div class="empty-search-icon">⌕</div>
                <strong>No Employee Found</strong>
                <p>Try another ARCO ID or employee name.</p>
              </div>
            `;
            return;
        }

        $("searchResults").innerHTML = `
          <div class="search-heading">
            <div>
              <h3>Search Results</h3>
              <p>${employees.length} employee(s) found</p>
            </div>
          </div>

          <div class="employee-results-grid">
            ${employees.map(employee => `
              <div class="employee-result-card">
                <div class="employee-result-info">
                  <div class="employee-avatar">
                    ${escapeHTML((employee.name || "E").charAt(0).toUpperCase())}
                  </div>

                  <div class="employee-result-details">
                    <strong>${escapeHTML(employee.name || "Unknown Employee")}</strong>
                    <span>${escapeHTML(employee.arcoId || employee.id || "")}</span>
                    <small>${escapeHTML(employee.designation || employee.trade || "Employee")}</small>
                  </div>
                </div>

                <button type="button" class="view-profile-btn"
                  data-employee-id="${escapeHTML(employee.arcoId || employee.id)}">
                  View Profile <span>→</span>
                </button>
              </div>
            `).join("")}
          </div>
        `;

        document.querySelectorAll(".view-profile-btn").forEach(button => {
            button.addEventListener("click", () => {
                loadEmployeeProfile(button.dataset.employeeId);
            });
        });

    } catch (error) {
        $("searchResults").innerHTML = `
          <div class="empty-search search-error">
            ${escapeHTML(error.message)}
          </div>
        `;
    }
}

async function loadEmployeeProfile(id) {
    $("employeeProfile").innerHTML = "<p>Loading employee profile...</p>";

    try {
        const data = await api("profile", { id });
        currentProfile = data.profile || data;
        currentEmployee = currentProfile.employee || currentProfile;

        renderEmployeeProfile("summary");

    } catch (error) {
        $("employeeProfile").innerHTML =
            `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}


function renderEmployeeProfile(tab) {
    const profile = currentProfile || {};
    const employee = profile.employee || profile;

    const attendance = getArray(profile, "attendance", "summary");
    const overtime = getArray(profile, "overtime");

    function parseProfileDate(value) {
        if (!value) return null;
        if (value instanceof Date) return value;

        const s = String(value).trim();
        let d;

        let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);

        if (m) {
            d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        } else {
            m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
            if (m) {
                d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
            } else {
                d = new Date(s);
            }
        }

        return isNaN(d.getTime()) ? null : d;
    }

    function makeCalendar(items, type) {
        const dateMap = {};

        items.forEach(item => {
            const date = parseProfileDate(item.date);
            if (!date) return;

            const key = [
                date.getFullYear(),
                String(date.getMonth() + 1).padStart(2, "0"),
                String(date.getDate()).padStart(2, "0")
            ].join("-");

            dateMap[key] = item;
        });

        const months = [...new Set(
            Object.keys(dateMap).map(key => key.slice(0, 7))
        )].sort();

        if (!months.length) {
            return `<div class="calendar-empty">No ${type} records available.</div>`;
        }

        const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

        return months.map(monthKey => {
            const [year, month] = monthKey.split("-").map(Number);
            const firstDay = new Date(year, month - 1, 1).getDay();
            const totalDays = new Date(year, month, 0).getDate();

            let daysHTML = "";

            for (let i = 0; i < firstDay; i++) {
                daysHTML += `<div class="calendar-day empty-day"></div>`;
            }

            for (let day = 1; day <= totalDays; day++) {
                const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const item = dateMap[key];

                if (type === "attendance") {
                    const status = item
                        ? String(item.status || item.attendance || "").toUpperCase()
                        : "";

                    const allowed = ["P", "A", "SL", "E", "AN", "T", "OFF"];
                    const safeStatus = allowed.includes(status) ? status : "";

                    daysHTML += `
                      <div class="calendar-day ${safeStatus ? "day-" + safeStatus.toLowerCase() : "day-no-data"}">
                        <span class="day-number">${day}</span>
                        ${safeStatus ? `<strong>${safeStatus}</strong>` : ""}
                      </div>
                    `;
                } else {
                    const hours = item
                        ? (item.hours ?? item.overtime ?? 0)
                        : "";

                    daysHTML += `
                      <div class="calendar-day ${item ? "day-overtime" : "day-no-data"}">
                        <span class="day-number">${day}</span>
                        ${item ? `<strong>${escapeHTML(hours)}h</strong>` : ""}
                      </div>
                    `;
                }
            }

            return `
              <div class="calendar-month">
                <div class="calendar-month-heading">
                  <h3>${new Date(year, month - 1).toLocaleString("en", { month: "long" })} ${year}</h3>
                </div>

                <div class="calendar-grid">
                  ${weekdays.map(day => `<div class="calendar-weekday">${day}</div>`).join("")}
                  ${daysHTML}
                </div>
              </div>
            `;
        }).join("");
    }

    const totalPresent = profile.totalPresent ?? 0;
    const totalAbsent = profile.totalAbsent ?? 0;
    const totalSickLeave = profile.totalSickLeave ?? 0;
    const totalOvertime = profile.totalOvertime ?? profile.totalHours ?? 0;

    $("employeeProfile").innerHTML = `
      <div class="profile-wrapper">

        <button type="button" class="profile-back-btn" id="profileBackBtn">
          ← Back to Attendance
        </button>

        <div class="profile-hero">
          <div class="profile-avatar">
            ${escapeHTML((employee.name || "E").charAt(0).toUpperCase())}
          </div>

          <div class="profile-hero-info">
            <span class="profile-label">EMPLOYEE PROFILE</span>
            <h2>${escapeHTML(employee.name || "")}</h2>
            <p>${escapeHTML(employee.arcoId || employee.id || "")}</p>
          </div>
        </div>

        <div class="profile-details-grid">
          <div class="profile-detail">
            <small>DESIGNATION / TRADE</small>
            <strong>${escapeHTML(employee.designation || employee.trade || "-")}</strong>
          </div>

          <div class="profile-detail">
            <small>CATEGORY</small>
            <strong>${escapeHTML(employee.category || "-")}</strong>
          </div>

          <div class="profile-detail">
            <small>SITE</small>
            <strong>${escapeHTML(employee.site || "-")}</strong>
          </div>
        </div>

        <div class="profile-tabs">
          <button type="button" id="summaryTab"
            class="${tab === "summary" ? "active" : ""}">
            <span>▦</span> Attendance Summary
          </button>

          <button type="button" id="overtimeTab"
            class="${tab === "overtime" ? "active" : ""}">
            <span>◷</span> Overtime
          </button>
        </div>

        <div id="profileTabContent">

          ${tab === "summary" ? `
            <div class="summary-stats">
              <div class="profile-stat stat-present">
                <small>TOTAL PRESENT</small>
                <strong>${escapeHTML(totalPresent)}</strong>
                <span>Present Days</span>
              </div>

              <div class="profile-stat stat-absent">
                <small>TOTAL ABSENT</small>
                <strong>${escapeHTML(totalAbsent)}</strong>
                <span>Absent Days</span>
              </div>

              <div class="profile-stat stat-sick">
                <small>SICK LEAVE</small>
                <strong>${escapeHTML(totalSickLeave)}</strong>
                <span>Sick Leave Days</span>
              </div>
            </div>

            <div class="calendar-section">
              <div class="calendar-title">
                <div>
                  <h3>Attendance Calendar</h3>
                  <p>Daily attendance record</p>
                </div>
              </div>

              <div class="calendar-legend">
                <span><i class="legend-p"></i> Present</span>
                <span><i class="legend-a"></i> Absent</span>
                <span><i class="legend-sl"></i> Sick Leave</span>
                <span><i class="legend-e"></i> Emergency</span>
                <span><i class="legend-an"></i> Annual Leave</span>
                <span><i class="legend-t"></i> Transferred</span>
                <span><i class="legend-off"></i> Off Day</span>
              </div>

              ${makeCalendar(attendance, "attendance")}
            </div>
          ` : `
            <div class="overtime-total-card">
              <div>
                <small>TOTAL OVERTIME</small>
                <h2>${escapeHTML(totalOvertime)} <span>Hours</span></h2>
                <p>Payroll cycle: 13th – 12th</p>
              </div>
              <div class="overtime-icon">◷</div>
            </div>

            <div class="calendar-section">
              <div class="calendar-title">
                <div>
                  <h3>Overtime Calendar</h3>
                  <p>Daily overtime hours</p>
                </div>
              </div>

              ${makeCalendar(overtime, "overtime")}
            </div>
          `}

        </div>
      </div>
    `;

    $("profileBackBtn").addEventListener("click", () => {
    showAttendancePage();
    window.scrollTo({ top: 0, behavior: "smooth" });
});

    $("summaryTab").addEventListener("click", () =>
        renderEmployeeProfile("summary"));

    $("overtimeTab").addEventListener("click", () =>
        renderEmployeeProfile("overtime"));
}




async function loadVacation() {
    loading();

    try {
        // PUBLIC VIEW: Only future applied records
        if (accessMode === "public") {
            const data = await api("vacation");
            if (activePage !== "vacation") return;

            const rows = getArray(data, "vacation", "employees", "records");

            $("pageContent").innerHTML = `
                <h2>Upcoming Vacation</h2>
                <div class="search-area">
                    <input id="vacationSearch" type="text"
                        placeholder="Search ARCO ID or employee name...">
                    <div id="vacationResults"></div>
                </div>
            `;

            function renderPublicVacation(list) {
                $("vacationResults").innerHTML = showTable(
                    ["ARCO ID", "Name", "Designation", "Leave Type",
                     "From Date", "To Date", "Application Status"],
                    list.map(e => [
                        e.arcoId || "",
                        e.name || "",
                        e.designation || "",
                        e.leaveType || "",
                        e.fromDate || "",
                        e.toDate || "",
                        e.status || ""
                    ])
                );
            }

            renderPublicVacation(rows);

            $("vacationSearch").addEventListener("input", event => {
                const q = event.target.value.trim().toUpperCase();

                const filtered = rows.filter(e =>
                    String(e.arcoId || "").toUpperCase().includes(q) ||
                    String(e.name || "").toUpperCase().includes(q)
                );

                renderPublicVacation(filtered);
            });

            return;
        }

        // ADMIN VIEW
        const data = await api("dashboard", { token: adminToken });
        if (activePage !== "vacation") return;

        const leave = data.leaveDashboard || {};

        const ongoing = getArray(leave, "ongoing");
        const emergency = getArray(leave, "emergency");
        const applied = getArray(leave, "applied");
        const finished = getArray(leave, "finished");

        const cards = [
    {
        key: "ongoing",
        title: "Ongoing",
        list: ongoing,
        hours: leave.ongoingHours || 0
    },
    {
        key: "emergency",
        title: "Emergency",
        list: emergency,
        hours: leave.emergencyHours || 0
    },
    {
        key: "applied",
        title: "Applied",
        list: applied,
        hours: leave.appliedHours || 0
    },
    {
        key: "finished",
        title: "Finished",
        list: finished,
        hours: leave.finishedHours || 0
    }
];

        $("pageContent").innerHTML = `
            <div class="leave-dashboard">

                <div class="leave-metrics-grid">
    ${cards.map(card => `
        <div class="leave-metric-card leave-${card.key}"
            data-leave-card="${card.key}">
            <h3>${card.title}</h3>
            <strong>${card.list.length}</strong>
            <p>Employees</p>
            <strong>${Number(card.hours || 0).toLocaleString()} Hrs</strong>
            <small>View Details →</small>
        </div>
                    `).join("")}
                </div>
                <div class="leave-total-card">
    <h3>TOTAL HOURS</h3>
    <strong>${Number(leave.totalHours || 0).toLocaleString()} Hrs</strong>
    <p>Ongoing + Applied + Finished</p>
</div>

                <div id="leaveDetails"></div>
            </div>
        `;

        const lists = {
            ongoing,
            emergency,
            applied,
            finished
        };

        document.querySelectorAll("[data-leave-card]").forEach(card => {
            card.addEventListener("click", () => {
                const key = card.dataset.leaveCard;
                const selected = lists[key];
                const title = cards.find(x => x.key === key).title;

                $("leaveDetails").innerHTML = `
                    <div class="leave-details-section">
                        <h2>${title} Vacation Details</h2>
                        ${showTable(
                            ["ARCO ID", "Name", "Designation", "Leave Type",
                             "From Date", "To Date", "Days", "Hours",
                             "Category", "Application Status"],
                            selected.map(e => [
                                e.arcoId,
                                e.name,
                                e.designation,
                                e.leaveType,
                                e.fromDate,
                                e.toDate,
                                e.days,
                                e.hours,
                                e.category,
                                e.status
                            ])
                        )}
                    </div>
                `;

                $("leaveDetails").scrollIntoView({
                    behavior: "smooth",
                    block: "start"
                });
            });
        });

    } catch (error) {
        $("pageContent").innerHTML =
            `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}


async function loadAppliedVacation() {
    loading();

    try {
        const data = await api("dashboard", { token: adminToken });
        const rows = getArray(data, "appliedVacation", "applied", "applications");

        $("pageContent").innerHTML = `
          <h2>Applied Vacation</h2>
          ${showTable(
              ["ARCO ID", "Name", "Designation", "From", "To", "Status"],
              rows.map(e => [
                  e.arcoId || e.id || "",
                  e.name || "",
                  e.designation || "",
                  e.fromDate || e.from || "",
                  e.toDate || e.to || "",
                  e.status || ""
              ])
          )}
        `;
    } catch (error) {
        $("pageContent").innerHTML =
            `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}

async function loadMasterList(type) {
    loading();

    try {
        const data = await api("dashboard", { token: adminToken });
        const rows = getArray(data, type, type === "manpower" ? "manpower" : type);

        $("pageContent").innerHTML = `
          <h2>${type === "manpower" ? "Current Manpower" :
              type === "staff" ? "Staff List" : "Labour List"}</h2>
          ${showTable(
              ["ARCO ID", "Name", "Designation", "Category", "Site"],
              rows.map(employeeRow)
          )}
        `;
    } catch (error) {
        $("pageContent").innerHTML =
            `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}

async function loadSiteTracker() {
    loading();

    try {
        const data = await api("dashboard", { token: adminToken });
        const tracker = data.siteTracker || data;

        $("pageContent").innerHTML = `
          <h2>Site Tracker</h2>
          <div class="summary-stats">
            <div>Present: ${escapeHTML(tracker.totalPresent ?? 0)}</div>
            <div>Absent: ${escapeHTML(tracker.totalAbsent ?? 0)}</div>
            <div>Total: ${escapeHTML(tracker.total ?? 0)}</div>
          </div>
          <h3>Trade-wise Attendance</h3>
          ${showTable(
              ["Trade", "Present", "Absent", "Total"],
              getArray(data, "trades", "tradeSummary").map(t => [
                  t.trade || t.designation || "",
                  t.present ?? 0,
                  t.absent ?? 0,
                  t.total ?? 0
              ])
          )}
        `;
    } catch (error) {
        $("pageContent").innerHTML =
            `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}

// ACCESS SCREEN BUTTONS
$("pinAccessBtn")?.addEventListener("click", () => {
    const modal = $("pinModal");

    if (!modal) {
        alert("PIN modal not found. Check index.html");
        return;
    }

    modal.classList.remove("hidden");
    modal.style.display = "flex";

    const pinField = $("pinInput");
    if (pinField) pinField.focus();
});

$("publicAccessBtn")?.addEventListener("click", () => showApp("public"));

$("closePinModal")?.addEventListener("click", () => {
    $("pinModal").classList.add("hidden");
    $("pinModal").style.display = "none";
    $("pinError").textContent = "";
});

$("verifyPinBtn")?.addEventListener("click", loginWithPin);

$("pinInput")?.addEventListener("keydown", event => {
    if (event.key === "Enter") loginWithPin();
});

// SIDEBAR NAVIGATION
document.querySelectorAll("[data-page]").forEach(button => {
    button.addEventListener("click", () => openPage(button.dataset.page));
});

// MOBILE SIDEBAR
$("menuBtn")?.addEventListener("click", () => {
    $("sidebar")?.classList.toggle("open");
});

// EXIT / LOGOUT
$("exitBtn")?.addEventListener("click", () => {
    adminToken = "";
    accessMode = "";
    currentProfile = null;
    currentEmployee = null;

    $("app")?.classList.add("hidden");
    $("accessScreen")?.classList.remove("hidden");
    $("pinModal")?.classList.add("hidden");
});

// INITIAL SCREEN
window.addEventListener("DOMContentLoaded", () => {
    $("app")?.classList.add("hidden");
    $("accessScreen")?.classList.remove("hidden");
    $("pinModal")?.classList.add("hidden");
});
