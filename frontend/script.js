const chatForm = document.getElementById("chat-form");
const userInput = document.getElementById("user-input");
const chatMessages = document.getElementById("chat-messages");
const newChatButton = document.getElementById("new-chat-button");
const conversationList = document.getElementById("conversation-list");
const conversationsStatus = document.getElementById("conversations-status");
const refreshConversationsButton = document.getElementById("refresh-conversations-button");

const toggleConversationsButton = document.getElementById(
    "toggle-conversations-button"
);
const conversationListPanel = document.getElementById(
    "conversation-list-panel"
);
const conversationsChevron = document.getElementById(
    "conversations-chevron"
);

if (toggleConversationsButton && conversationListPanel) {
    toggleConversationsButton.addEventListener("click", () => {
        const isOpening = conversationListPanel.hidden;

        conversationListPanel.hidden = !isOpening;
        toggleConversationsButton.setAttribute(
            "aria-expanded",
            String(isOpening)
        );

        if (conversationsChevron) {
            conversationsChevron.textContent = isOpening ? "▴" : "▾";
        }

        if (isOpening) {
            loadConversations();
        }
    });
}

async function loadConversations() {
    const token = sessionStorage.getItem("anatomymate_token");

    if (!token || !conversationList) return;

    try {
        conversationsStatus.textContent = "Loading saved conversations...";

        const response = await fetch("/api/conversations", {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error("Unable to load conversations.");
        }

        const data = await response.json();
        const conversations = Array.isArray(data.conversations)
            ? data.conversations
            : [];
        console.log("DEBUG titles received by frontend:", conversations.map(c => ({
            id: c.id,
            title: c.title
        })));

        conversationList.replaceChildren();

        if (conversations.length === 0) {
            conversationsStatus.textContent = "No saved conversations yet.";
            return;
        }

        conversationsStatus.textContent = "Select a conversation to reopen it.";

        conversations.forEach((conversation) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "conversation-item";
            button.textContent = conversation.title || "Untitled conversation";

            button.addEventListener("click", async () => {
                currentConversationId = String(conversation.id);

                sessionStorage.setItem(
                    "anatomymate_conversation_id",
                    currentConversationId
                );

                await loadChatHistory();
                showAppPage("chat");
            });

            conversationList.appendChild(button);
        });
    } catch (error) {
        console.error("Load conversations error:", error);
        conversationsStatus.textContent =
            "Could not load conversations. Please try Refresh.";
    }
}

if (refreshConversationsButton) {
    refreshConversationsButton.addEventListener("click", () => {
        loadConversations();
    });
}

let currentConversationId = sessionStorage.getItem(
    "anatomymate_conversation_id"
);

console.log("Current conversation ID:", currentConversationId);

if (newChatButton) {
    newChatButton.addEventListener("click", async () => {
        const token = sessionStorage.getItem("anatomymate_token");

        if (!token) {
            alert("Please log in before starting a new chat.");
            return;
        }

        try {
            const response = await fetch("/api/conversations", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`
                }
            });

            if (!response.ok) {
                throw new Error("Unable to create a new conversation.");
            }

            const conversation = await response.json();

            currentConversationId = String(conversation.id);
            sessionStorage.setItem(
                "anatomymate_conversation_id",
                currentConversationId
            );

            chatMessages.replaceChildren();
            userInput.value = "";
            userInput.focus();

            await loadConversations();
        } catch (error) {
            console.error("New chat error:", error);
            alert("Could not start a new chat. Please try again.");
        }
    });
}

async function loadChatHistory() {
    const token = sessionStorage.getItem("anatomymate_token");

    if (!token || !chatMessages || !currentConversationId) return;
    
    try {
        const response = await fetch( 
            `/api/chat/history?conversation_id=${encodeURIComponent(currentConversationId)}`,
            {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error("Unable to load chat history.");
        }

        const data = await response.json();
        const messages = Array.isArray(data.messages)
            ? data.messages
            : [];

        // Remove old displayed messages before restoring history.
        chatMessages.replaceChildren();

        messages.forEach((message) => {
            const messageElement = document.createElement("div");

            messageElement.className =
                message.role === "user"
                    ? "message user"
                    : "message bot";

            if (message.role === "assistant") {
                messageElement.innerHTML = marked.parse(
                    message.content || ""
                );
            } else {
                messageElement.textContent = message.content || "";
            }

            chatMessages.appendChild(messageElement);
        });

        chatMessages.scrollTop = chatMessages.scrollHeight;

    } catch (error) {
        console.error("AnatomyMate history error:", error);
    }
}

if (chatForm) {
chatForm.addEventListener("submit", async function (event) {

    event.preventDefault();

    const message = userInput.value.trim();

    if (message === "") {
        return;
    }

    // Show user's message
    const userMessage = document.createElement("div");
    userMessage.className = "message user";
    userMessage.textContent = message;

    chatMessages.appendChild(userMessage);

    // Clear input
    userInput.value = "";

    // Show thinking message
    const thinkingMessage = document.createElement("div");
    thinkingMessage.className = "message bot";
    thinkingMessage.textContent = "Thinking...";

    chatMessages.appendChild(thinkingMessage);

    try {

        const response = await fetch("/api/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${sessionStorage.getItem("anatomymate_token")}`
            },
            body: JSON.stringify({
                message: message,
                conversation_id: currentConversationId
                    ? Number(currentConversationId)
                    : null
            })
                });

        
        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.detail || data.error || data.reply ||
                `Server error (${response.status})`
            );
        }

        if (data.reply) {
            thinkingMessage.innerHTML = marked.parse(data.reply);
            await loadConversations();
            console.log("Conversation list refreshed.");
        } else {
            thinkingMessage.textContent =
                "The AI returned an empty response. Please try again.";
        }

    
    } catch (error) {

        console.error("AnatomyMate chat error:", error);

        thinkingMessage.textContent =
            `❌ ${error.message || "Something went wrong. Please try again."}`;
    }

    chatMessages.scrollTop = chatMessages.scrollHeight;
});
}

// Make anatomy topic cards clickable
const topicCards = document.querySelectorAll(".topic-card");

topicCards.forEach((card) => {
    card.addEventListener("click", () => {
        const topic = card.querySelector("h3").textContent;

        userInput.value = `Teach me ${topic}. Start with the basic concepts and important exam topics.`;

        userInput.focus();
    });
});


 // Suggested question buttons
const suggestionButtons = document.querySelectorAll(".suggestion");

suggestionButtons.forEach((button) => {
    button.addEventListener("click", () => {
        const buttonText = button.textContent.toLowerCase();

        if (buttonText.includes("10 anatomy mcqs")) {
            if (!sessionStorage.getItem("anatomymate_token")) {
                alert("Please log in before starting the anatomy quiz.");
                return;
            }

            startInteractiveQuiz();
            return;
        }

        userInput.value = button.textContent.trim();
        chatForm.dispatchEvent(new Event("submit"));
    });
});

// ===============================
// INTERACTIVE ANATOMY QUIZ
// ===============================

let quizQuestions = [];
let quizAnswers = [];
let quizId = null;
let quizResult = null;

let currentQuestion = 0;
let quizScore = 0;

const quizContainer = document.getElementById("quiz-container");
const quizQuestion = document.getElementById("quiz-question");
const quizOptions = document.getElementById("quiz-options");
const quizProgress = document.getElementById("quiz-progress");
const quizScoreDisplay = document.getElementById("quiz-score");
const quizFeedback = document.getElementById("quiz-feedback");
const nextQuestionButton = document.getElementById("next-question");
const startQuizButton = document.getElementById("start-quiz");

async function startInteractiveQuiz() {
    quizScore = 0;
    currentQuestion = 0;
    quizAnswers = [];
    quizId = null;
    quizResult = null;

    startQuizButton.disabled = true;
    startQuizButton.textContent = "Generating Quiz...";

    try {
        const response = await fetch("/api/quiz", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${sessionStorage.getItem("anatomymate_token")}`
            },
            body: JSON.stringify({
                topic: "Human Anatomy",
                difficulty: "undergraduate",
                number: 10,
                mode: "practice"
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error("Quiz API error:", response.status, errorText);
            throw new Error(`Quiz API failed (${response.status}): ${errorText}`);
        }

        const data = await response.json();

        if (!data.questions || data.questions.length === 0) {
            throw new Error("No quiz questions received");
        }

        quizId = data.quiz_id;
        quizQuestions = data.questions;
        quizAnswers = new Array(quizQuestions.length).fill(null);

        quizContainer.style.display = "block";
        showQuestion();

    } catch (error) {
        console.error(error);
        alert(`❌ ${error.message}`);
    }

    startQuizButton.disabled = false;
    startQuizButton.textContent = "🎯 Start Anatomy Quiz";
}

function showQuestion() {

    const question = quizQuestions[currentQuestion];

    quizProgress.textContent =
        `Question ${currentQuestion + 1} of ${quizQuestions.length}`;

    quizScoreDisplay.textContent =
        `Score: ${quizScore}`;

    quizQuestion.textContent = question.question;

    quizOptions.innerHTML = "";

    quizFeedback.textContent = "";

    nextQuestionButton.style.display = "none";

    question.options.forEach((option, index) => {

        const button = document.createElement("button");

        button.textContent =
            `${String.fromCharCode(65 + index)}. ${option}`;

        button.className = "quiz-option";

        button.addEventListener("click", () => {
            checkAnswer(index);
        });

        quizOptions.appendChild(button);
    });
}

function checkAnswer(selectedAnswer) {

    const question = quizQuestions[currentQuestion];

    quizAnswers[currentQuestion] = selectedAnswer;

    const optionButtons =
        document.querySelectorAll(".quiz-option");

    optionButtons.forEach(button => {
        button.disabled = true;
    });

    quizFeedback.textContent = "Answer recorded.";

    quizScoreDisplay.textContent =
        `Question ${currentQuestion + 1} answered`;

    nextQuestionButton.style.display = "block";
}

async function submitQuiz() {
    if (quizId === null || quizAnswers.some(answer => answer === null)) {
        quizFeedback.textContent = "Please answer every question before submitting.";
        return;
    }

    quizFeedback.textContent = "Submitting quiz...";
    nextQuestionButton.disabled = true;

    try {
        const response = await fetch("/api/quiz/submit", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${sessionStorage.getItem("anatomymate_token")}`
            },
            body: JSON.stringify({
                quiz_id: quizId,
                answers: quizAnswers
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "Quiz submission failed.");
        }

        quizResult = data.result;
        quizScore = quizResult.correct_answers;

        quizQuestion.textContent = "🎉 Quiz Complete!";
        quizOptions.innerHTML = "";
        quizFeedback.textContent =
            `You scored ${quizResult.correct_answers} out of ${quizResult.total_questions} (${quizResult.score_percentage}%).`;
        quizProgress.textContent = "Completed";
        quizScoreDisplay.textContent = `Score: ${quizResult.score_percentage}%`;

        nextQuestionButton.style.display = "none";
        startQuizButton.textContent = "🔄 Try Again";
        startQuizButton.style.display = "block";

    } catch (error) {
        console.error("Quiz submission error:", error);
        quizFeedback.textContent = error.message || "Could not submit quiz. Please try again.";
    } finally {
        nextQuestionButton.disabled = false;
    }
}

if (nextQuestionButton) {
    nextQuestionButton.addEventListener("click", () => {

    currentQuestion++;

    if (currentQuestion < quizQuestions.length) {

        showQuestion();

    } else {
        submitQuiz();
    }
    });
}

if (startQuizButton) {
    startQuizButton.addEventListener("click", startInteractiveQuiz);
}

/* AnatomyMate Student Authentication */

const authSection = document.getElementById("auth-section");
const appContent = document.getElementById("app-content");

/* AnatomyMate: Restore and verify student session */

async function checkStudentSession() {
    const token = sessionStorage.getItem("anatomymate_token");

    if (!token) {
        authSection.style.display = "flex";
        appContent.style.display = "none";
        return;
    }

    try {
        const response = await fetch("/api/me", {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        if (!response.ok) {
            throw new Error("Session expired or invalid.");
        }

        const data = await response.json();
        const student = data.student;

        // Keep the student information up to date.
        sessionStorage.setItem(
            "anatomymate_student",
            JSON.stringify(student)
        );

        // Keep the app hidden until the user's role is checked.
        authSection.style.display = "none";
        appContent.style.display = "block";

        if (adminDashboard) {
        adminDashboard.hidden = true;
        }

        // Create or update the welcome message.
        let welcome = document.getElementById("student-welcome");

        if (!welcome) {
            welcome = document.createElement("p");
            welcome.id = "student-welcome";
            appContent.prepend(welcome);
        }

        welcome.textContent = `Welcome, ${student.name}!`;
        loadAdminDashboard();
        await loadChatHistory();
        await loadConversations();

    } catch (error) {
        sessionStorage.removeItem("anatomymate_token");
        sessionStorage.removeItem("anatomymate_student");

        authSection.style.display = "flex";
        appContent.style.display = "none";

        showAuthMessage(
            "Your session has expired. Please log in again.",
            "error"
        );
    }
}

checkStudentSession();

/* AnatomyMate Admin Dashboard */

const adminDashboard = document.getElementById("admin-dashboard");
const adminStudentCount = document.getElementById("admin-student-count");
const adminStudentsBody = document.getElementById("admin-students-body");
const adminStatus = document.getElementById("admin-status");
const adminSearch = document.getElementById("admin-student-search");
const adminRefreshButton = document.getElementById("admin-refresh-button");

let adminStudents = [];

async function loadAdminDashboard() {
    const token = sessionStorage.getItem("anatomymate_token");

    if (!token || !adminDashboard) return;

    adminDashboard.hidden = true;

    try {
        const adminResponse = await fetch("/api/admin/me", {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!adminResponse.ok) {
            // Ordinary students should not see the admin dashboard.
            adminDashboard.hidden = true;
            return;
        }

        adminDashboard.hidden = false;
        adminStatus.textContent = "Loading students...";

        const response = await fetch("/api/admin/students", {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
            throw new Error("Unable to load students.");
        }

        const data = await response.json();
        adminStudents = Array.isArray(data.students) ? data.students : [];

        adminStudentCount.textContent = data.total ?? adminStudents.length;
        renderAdminStudents();
        adminStatus.textContent = `Loaded ${adminStudents.length} student records.`;

    } catch (error) {
        adminStatus.textContent = error.message || "Could not load the dashboard.";
    }
}

function renderAdminStudents() {
    if (!adminStudentsBody) return;

    const searchTerm = (adminSearch?.value || "").trim().toLowerCase();

    const filteredStudents = adminStudents.filter(student =>
        (student.name || "").toLowerCase().includes(searchTerm) ||
        (student.email || "").toLowerCase().includes(searchTerm)
    );

    adminStudentsBody.replaceChildren();

    if (filteredStudents.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.textContent = "No matching students found.";
        row.appendChild(cell);
        adminStudentsBody.appendChild(row);
        return;
    }

    filteredStudents.forEach(student => {
        const row = document.createElement("tr");

        const registered = student.created_at
            ? new Date(student.created_at).toLocaleDateString()
            : "—";

        [
            student.id ?? "—",
            student.name ?? "—",
            student.email ?? "—",
            student.role ?? "student",
            registered
        ].forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = String(value);
            row.appendChild(cell);
        });

        adminStudentsBody.appendChild(row);
    });
}

if (adminSearch) {
    adminSearch.addEventListener("input", renderAdminStudents);
}

if (adminRefreshButton) {
    adminRefreshButton.addEventListener("click", loadAdminDashboard);
}

const loginForm = document.getElementById("login-form");
const registerForm = document.getElementById("register-form");

const showLoginButton = document.getElementById("show-login");
const showRegisterButton = document.getElementById("show-register");

const authMessage = document.getElementById("auth-message");

function showAuthMessage(message, type = "") {
    authMessage.textContent = message;
    authMessage.className = type;
}

showLoginButton.addEventListener("click", () => {
    loginForm.style.display = "block";
    registerForm.style.display = "none";

    showLoginButton.classList.add("active");
    showRegisterButton.classList.remove("active");

    showAuthMessage("");
});

showRegisterButton.addEventListener("click", () => {
    registerForm.style.display = "block";
    loginForm.style.display = "none";

    showRegisterButton.classList.add("active");
    showLoginButton.classList.remove("active");

    showAuthMessage("");
});

registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const submitButton = registerForm.querySelector(
        'button[type="submit"]'
    );

    submitButton.disabled = true;
    submitButton.textContent = "Creating account...";

    try {
        const response = await fetch("/api/register", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                name: document.getElementById("register-name").value.trim(),
                email: document.getElementById("register-email").value.trim(),
                password: document.getElementById("register-password").value
            })
        });

        const data = await response.json();

        if (!response.ok || data.error) {
            throw new Error(data.error || "Registration failed.");
        }

        showAuthMessage(
            "Account created successfully! You can now log in.",
            "success"
        );

        registerForm.reset();
        showLoginButton.click();

        showAuthMessage(
            "Account created successfully! Please log in.",
            "success"
        );
    } catch (error) {
        showAuthMessage(error.message, "error");
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Create Account";
    }
});

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const submitButton = loginForm.querySelector(
        'button[type="submit"]'
    );

    submitButton.disabled = true;
    submitButton.textContent = "Logging in...";

    try {
        const response = await fetch("/api/login", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                email: document.getElementById("login-email").value.trim(),
                password: document.getElementById("login-password").value
            })
        });

        const data = await response.json();

        if (!response.ok || data.error || data.detail) {
            throw new Error(
                data.error || data.detail || "Registration failed."
            );
        }

        // Temporary session storage for this browser tab.
        sessionStorage.setItem("anatomymate_token", data.access_token);
        sessionStorage.setItem(
            "anatomymate_student",
            JSON.stringify(data.student)
        );

        showAuthMessage("Login successful!", "success");

        // Display the app after successful login.
        authSection.style.display = "none";
        appContent.style.display = "block";

        // Keep the admin dashboard hidden until authorization is verified.
        if (adminDashboard) {
            adminDashboard.hidden = true;
        }

        // Create or update the welcome message.
        let welcome = document.getElementById("student-welcome");

        if (!welcome) {
            welcome = document.createElement("p");
            welcome.id = "student-welcome";
            appContent.prepend(welcome);
        }

        welcome.textContent = `Welcome, ${data.student.name}!`;

        // Verify admin access using the backend.
        await loadAdminDashboard();
        await loadChatHistory();
        await loadConversations();
        
        } catch (error) {
            showAuthMessage(error.message || "Login failed.", "error");
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = "Login";
        }
    });

/* AnatomyMate Logout */
const logoutButton = document.getElementById("logout-button");

logoutButton.addEventListener("click", () => {
    sessionStorage.removeItem("anatomymate_token");
    sessionStorage.removeItem("anatomymate_student");

    const welcome = document.getElementById("student-welcome");
    if (welcome) {
        welcome.remove();
    }

    appContent.style.display = "none";
    authSection.style.display = "flex";

    loginForm.reset();
    registerForm.reset();

    showLoginButton.click();
    showAuthMessage("You have logged out successfully.", "success");
});

/* =================================
   AnatomyMate Page Navigation
================================= */

const appNavigation = document.querySelector(".sidebar-navigation");
const navigationItems = document.querySelectorAll(
    ".sidebar-navigation .sidebar-item[data-page]"
);
const sidebarToggle = document.getElementById("sidebar-toggle");
const appShell = document.querySelector(".app-shell");

function showAppPage(page) {
    const hero = document.querySelector("#app-content .hero");
    const topics = document.querySelector("#app-content .topics");
    const chatContainer = document.querySelector("#app-content .chat-container");
    const footer = document.querySelector("#app-content .footer");
    const quizContainer = document.getElementById("quiz-container");
    const conversationHistory = document.querySelector(".conversation-history");
    const mePage = document.getElementById("me-page");
    const panel = document.getElementById("conversation-list-panel");
    const recentChatsPage = document.getElementById("recent-chats-page");

    if (!chatContainer || !quizContainer || !mePage || !recentChatsPage) return;

    // Hide all page content first.
    if (hero) hero.style.display = "none";
    if (topics) topics.style.display = "none";
    chatContainer.style.display = "none";
    quizContainer.style.display = "none";
    mePage.style.display = "none";
    recentChatsPage.style.display = "none";
    if (footer) footer.style.display = "none";

    // Reset page navigation highlights.
    navigationItems.forEach((item) => {
        item.classList.toggle("active", item.dataset.page === page);
    });

    if (page === "chat") {
        if (hero) hero.style.display = "";
        if (topics) topics.style.display = "";
        chatContainer.style.display = "";

        // Keep the conversation list collapsed in the main chat view.
        if (panel) panel.hidden = true;
        if (conversationHistory) conversationHistory.style.display = "";
    } else if (page === "recent") {
    recentChatsPage.style.display = "block";

    if (conversationHistory) {
        conversationHistory.style.display = "block";
    }

    if (panel) {
        panel.hidden = false;
    }

    if (typeof loadConversations === "function") {
        loadConversations();
    }
    } else if (page === "quiz") {
        quizContainer.style.display = "block";
    } else if (page === "me") {
        mePage.style.display = "block";

        const studentData = JSON.parse(
            sessionStorage.getItem("anatomymate_student") || "{}"
        );

        const profileName = document.getElementById("profile-name");
        const profileEmail = document.getElementById("profile-email");

        if (profileName) {
            profileName.textContent = studentData.name || "Student";
        }

        if (profileEmail) {
            profileEmail.textContent = studentData.email || "Not available";
        }
    }

    if (footer) footer.style.display = "block";

    window.scrollTo({ top: 0, behavior: "smooth" });
}

if (appNavigation) {
    navigationItems.forEach((item) => {
        item.addEventListener("click", () => {
            showAppPage(item.dataset.page);
        });
    });
}

/* Sidebar mobile toggle */
if (sidebarToggle && appShell) {
    sidebarToggle.addEventListener("click", () => {
        const isOpen = appShell.classList.toggle("sidebar-open");

        sidebarToggle.setAttribute("aria-expanded", String(isOpen));
    });
}

/* Close the mobile sidebar after selecting a page */
navigationItems.forEach((item) => {
    item.addEventListener("click", () => {
        appShell?.classList.remove("sidebar-open");

        if (sidebarToggle) {
            sidebarToggle.setAttribute("aria-expanded", "false");
        }
    });
});

/* Sidebar logout uses the existing logout button */
const sidebarLogoutButton = document.getElementById("sidebar-logout-button");
const existingLogoutButton = document.getElementById("logout-button");

if (sidebarLogoutButton && existingLogoutButton) {
    sidebarLogoutButton.addEventListener("click", () => {
        existingLogoutButton.click();
    });
}

/* =================================
   AnatomyMate Change Password
================================= */

const changePasswordForm = document.getElementById("change-password-form");

if (changePasswordForm) {
    changePasswordForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const currentPassword = document.getElementById("current-password").value;
        const newPassword = document.getElementById("new-password").value;
        const confirmPassword = document.getElementById("confirm-password").value;
        const passwordStatus = document.getElementById("password-status");
        const token = sessionStorage.getItem("anatomymate_token");

        passwordStatus.textContent = "";

        if (newPassword !== confirmPassword) {
            passwordStatus.textContent = "New passwords do not match.";
            return;
        }

        if (newPassword.length < 8) {
            passwordStatus.textContent = "Password must be at least 8 characters.";
            return;
        }

        if (!token) {
            passwordStatus.textContent = "Please log in again.";
            return;
        }

        const submitButton = changePasswordForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        submitButton.textContent = "Updating...";

        try {
            const response = await fetch("/api/change-password", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({
                    current_password: currentPassword,
                    new_password: newPassword
                })
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.detail || "Unable to update password.");
            }

            passwordStatus.textContent = "Password updated successfully.";
            changePasswordForm.reset();
        } catch (error) {
            passwordStatus.textContent = error.message;
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = "Update Password";
        }
    });
}

// Register AnatomyMate service worker
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/service-worker.js")
            .then(() => console.log("AnatomyMate app is ready"))
            .catch((error) => console.error("Service worker error:", error));
    });
}