import os
import time

from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from google import genai
from database import SessionLocal, Student, ChatMessage, Conversation, QuizResult, ActiveQuiz
from passlib.context import CryptContext
import re


def make_conversation_title(message: str) -> str:
    """Create a readable conversation title from the student's question."""
    title = message.strip()

    # Remove common opening phrases.
    title = re.sub(
        r"^(please\s+)?(discuss|explain|describe|define|what is|what are|tell me about)\s+(the\s+|a\s+|an\s+)?",
        "",
        title,
        flags=re.IGNORECASE
    )

    # Remove trailing punctuation and capitalize words.
    title = title.strip(" .?!")
    title = title[:1].upper() + title[1:] if title else "New Chat"

    # Keep titles short enough for the conversation list.
    if len(title) > 50:
        title = title[:47].rsplit(" ", 1)[0] + "..."

    return title

# Load environment variables
load_dotenv()

# Get Gemini API key
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "").strip().lower()

# Create Gemini client
client = genai.Client(api_key=GEMINI_API_KEY)

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Create FastAPI app
app = FastAPI(
    title="AnatomyMate.ai",
    description="AI-powered Human Anatomy learning platform",
    version="1.0.0"
)

# Allow frontend connections
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.post("/api/register")
def register_student(data: dict):
    name = data.get("name", "").strip()
    email = data.get("email", "").strip().lower()
    password = data.get("password", "")

    if not name or not email or not password:
        raise HTTPException(
            status_code=400,
            detail="Name, email, and password are required."
        )

    if len(password) < 6:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 6 characters."
        )

    if len(name) > 100:
        raise HTTPException(
            status_code=400,
            detail="Name must not exceed 100 characters."
        )

    if len(email) > 254 or "@" not in email:
        raise HTTPException(
            status_code=400,
            detail="Please provide a valid email address."
        )

    db = SessionLocal()

    try:
        existing_student = db.query(Student).filter(
            Student.email == email
        ).first()

        if existing_student:
            raise HTTPException(
                status_code=409,
                detail="An account with this email already exists."
            )

        password_hash = pwd_context.hash(password)

        student = Student(
            name=name,
            email=email,
            password_hash=password_hash,
            role="student"
)

        db.add(student)
        db.commit()
        db.refresh(student)

        return {
            "message": "Student account created successfully.",
            "student": {
                "id": student.id,
                "name": student.name,
                "email": student.email,
                "role": student.role,
            }
        }

    finally:
        db.close()


from jose import jwt
from datetime import datetime, timedelta, timezone

SECRET_KEY = os.getenv("SECRET_KEY", "").strip()

if not SECRET_KEY:
    raise RuntimeError(
        "SECRET_KEY is missing. Set it in the backend .env file."
    )
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60

security = HTTPBearer()

def get_current_student(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        student_id = int(payload["sub"])

        db = SessionLocal()
        try:
            student = db.query(Student).filter(
                Student.id == student_id
            ).first()

            if student is None:
                raise HTTPException(
                    status_code=401,
                    detail="Student account not found."
                )

            return {
                "id": student.id,
                "name": student.name,
                "email": student.email,
                "role": student.role
            }
        finally:
            db.close()

    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token."
        )

def require_admin(
    current_student: dict = Depends(get_current_student)
):
    if not ADMIN_EMAIL:
        raise HTTPException(
            status_code=503,
            detail="Admin access is not configured."
        )

    if (
        current_student["email"].lower() != ADMIN_EMAIL
        or current_student.get("role") != "admin"
    ):
        raise HTTPException(
            status_code=403,
            detail="Administrator access required."
        )

    return current_student

@app.post("/api/login")
def login_student(data: dict):
    email = data.get("email", "").strip().lower()
    password = data.get("password", "")

    if not email or not password:
        return {"error": "Email and password are required."}

    db = SessionLocal()

    try:
        student = db.query(Student).filter(
            Student.email == email
        ).first()

        if not student or not pwd_context.verify(
            password, student.password_hash
        ):
            return {"error": "Invalid email or password."}

        token = jwt.encode(
            {
                "sub": str(student.id),
                "email": student.email,
                "exp": datetime.now(timezone.utc)
                + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
            },
            SECRET_KEY,
            algorithm=ALGORITHM,
        )

        return {
            "message": "Login successful.",
            "access_token": token,
            "token_type": "bearer",
            "student": {
                "id": student.id,
                "name": student.name,
                "email": student.email,
            },
        }

    finally:
        db.close()

@app.get("/api/me")
def get_my_profile(
    current_student: dict = Depends(get_current_student)
):
    return {
        "message": "Authenticated successfully.",
        "student": current_student
    }

@app.post("/api/change-password")
def change_password(
    data: dict,
    current_student: dict = Depends(get_current_student)
):
    current_password = data.get("current_password", "")
    new_password = data.get("new_password", "")

    if not current_password or not new_password:
        raise HTTPException(
            status_code=400,
            detail="Current password and new password are required."
        )

    if len(new_password) < 8:
        raise HTTPException(
            status_code=400,
            detail="New password must be at least 8 characters."
        )

    if current_password == new_password:
        raise HTTPException(
            status_code=400,
            detail="New password must be different from the current password."
        )

    db = SessionLocal()

    try:
        student = db.query(Student).filter(
            Student.id == current_student["id"]
        ).first()

        if student is None:
            raise HTTPException(
                status_code=404,
                detail="Student account not found."
            )

        if not pwd_context.verify(
            current_password, student.password_hash
        ):
            raise HTTPException(
                status_code=400,
                detail="Current password is incorrect."
            )

        student.password_hash = pwd_context.hash(new_password)
        db.commit()

        return {"message": "Password updated successfully."}

    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        print("Change password error:", repr(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to update password. Please try again."
        )
    finally:
        db.close()

@app.get("/api/health")
def health():
    return {"status": "healthy"}

@app.get("/api/admin/me")
def admin_profile(
    current_admin: dict = Depends(require_admin)
):
    return {
        "message": "Admin access verified.",
        "admin": current_admin
    }

@app.get("/api/admin/students")
def admin_list_students(
    current_admin: dict = Depends(require_admin)
):
    db = SessionLocal()

    try:
        students = db.query(Student).order_by(
            Student.created_at.desc()
        ).all()

        return {
            "total": len(students),
            "students": [
                {
                    "id": student.id,
                    "name": student.name,
                    "email": student.email,
                    "role": student.role,
                    "created_at": (
                        student.created_at.isoformat()
                        if student.created_at else None
                    )
                }
                for student in students
            ]
        }
    finally:
        db.close()

@app.post("/api/conversations")
def create_conversation(
    current_student: dict = Depends(get_current_student)
):
    db = SessionLocal()

    try:
        conversation = Conversation(
            student_id=current_student["id"],
            title="New Chat"
        )

        db.add(conversation)
        db.commit()
        db.refresh(conversation)

        return {
            "id": conversation.id,
            "title": conversation.title,
            "created_at": (
                conversation.created_at.isoformat()
                if conversation.created_at else None
            )
        }

    except Exception as e:
        db.rollback()
        print("Create conversation error:", repr(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to create a new conversation."
        )

    finally:
        db.close()

@app.get("/api/conversations")
def list_conversations(
    current_student: dict = Depends(get_current_student)
):
    db = SessionLocal()

    try:
        conversations = (
            db.query(Conversation)
            .filter(
                Conversation.student_id == current_student["id"]
            )
            .order_by(Conversation.updated_at.desc())
            .all()
        )
        
        # Automatically rename older chats using their first user message.
        for conversation in conversations:
            if conversation.title == "New Chat":
                first_message = (
                    db.query(ChatMessage)
                    .filter(
                        ChatMessage.conversation_id == conversation.id,
                        ChatMessage.student_id == current_student["id"],
                        ChatMessage.role == "user"
                    )
                    .order_by(ChatMessage.id.asc())
                    .first()
                )

                if first_message:
                    conversation.title = make_conversation_title(
                        first_message.content
                    )

        db.commit()

        return {
            "conversations": [
                {
                    "id": conversation.id,
                    "title": conversation.title,
                    "created_at": (
                        conversation.created_at.isoformat()
                        if conversation.created_at else None
                    ),
                    "updated_at": (
                        conversation.updated_at.isoformat()
                        if conversation.updated_at else None
                    )
                }
                for conversation in conversations
            ]
        }

    except Exception as e:
        print("List conversations error:", repr(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to load conversations."
        )

    finally:
        db.close()

@app.post("/api/chat")
def chat(
    data: dict,
    current_student: dict = Depends(get_current_student)
):
    message = data.get("message", "")
    conversation_id = data.get("conversation_id")

    if conversation_id is not None:
        if isinstance(conversation_id, bool) or not isinstance(conversation_id, int):
            raise HTTPException(
                status_code=400,
                detail="Conversation ID must be an integer."
            )

    if not isinstance(message, str):
        raise HTTPException(
            status_code=400,
            detail="Message must be text."
        )

    message = message.strip()

    if not message:
        return {"reply": "Please enter an anatomy question."}

    if len(message) > 5000:
        raise HTTPException(
            status_code=400,
            detail="Your message is too long. Please keep it under 5,000 characters."
        )

    db = SessionLocal()

    try:
        if conversation_id is None:
            conversation = Conversation(
                student_id=current_student["id"],
                title=make_conversation_title(message)
            )
            db.add(conversation)
            db.commit()
            db.refresh(conversation)
            conversation_id = conversation.id
            
        else:
            conversation = db.query(Conversation).filter(
                Conversation.id == conversation_id,
                Conversation.student_id == current_student["id"]
            ).first()

            if conversation is None:
                raise HTTPException(
                    status_code=404,
                    detail="Conversation not found."
                )
            # Rename only if this conversation has no previous messages.
            existing_message = db.query(ChatMessage).filter(
                ChatMessage.conversation_id == conversation_id,
                ChatMessage.student_id == current_student["id"]
            ).first()

            print("DEBUG conversation ID:", conversation_id)
            print("DEBUG existing message:", existing_message)
            print("DEBUG title before update:", conversation.title)

            if existing_message is None:
                conversation.title = make_conversation_title(message)
                print("DEBUG generated title:", conversation.title)
                db.commit()
        
        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=message,
            config={
                "system_instruction": """
You are AnatomyMate, an AI tutor specialized in Human Anatomy.

Explain concepts in simple language first and use correct anatomical
terminology. Organize longer answers with headings and bullet points.
Give examples when useful. For anatomical structures, explain location,
relations, parts, blood supply, nerve supply, function, and clinical
relevance when appropriate. Help students prepare for university
examinations. If a question is not related to anatomy, politely explain
that you are primarily an Anatomy tutor but still try to help when
appropriate. Never invent anatomical facts. If uncertain, say so.
"""
            }
        )

        if not response.text or not response.text.strip():
            raise HTTPException(
                status_code=502,
                detail="The AI returned an empty response. Please try again."
            )

        reply = response.text.strip()

        db.add_all([
            ChatMessage(
                student_id=current_student["id"],
                conversation_id=conversation_id,
                role="user",
                content=message
            ),
            ChatMessage(
                student_id=current_student["id"],
                conversation_id=conversation_id,
                role="assistant",
                content=reply
            )
        ])

        conversation.updated_at = datetime.utcnow()

        db.commit()

        return {"reply": reply}

    except HTTPException:
        db.rollback()
        raise

    except Exception as e:
        db.rollback()
        print("Chat error:", repr(e))
        raise HTTPException(
            status_code=503,
            detail="The AI tutor or chat history service is temporarily unavailable. Please try again."
        )

    finally:
        db.close()

@app.get("/api/chat/history")
def get_chat_history(
    conversation_id: int,
    current_student: dict = Depends(get_current_student)
):
    
    db = SessionLocal()

    try:
        conversation = db.query(Conversation).filter(
            Conversation.id == conversation_id,
            Conversation.student_id == current_student["id"]
        ).first()

        if conversation is None:
            raise HTTPException(
                status_code=404,
                detail="Conversation not found."
            )

        messages = (
            db.query(ChatMessage)
            .filter(
                ChatMessage.student_id == current_student["id"],
                ChatMessage.conversation_id == conversation_id
            )
            .order_by(ChatMessage.id.asc())
            .limit(200)
            .all()
        )
        
        return {
            "messages": [
                {
                    "id": message.id,
                    "role": message.role,
                    "content": message.content,
                    "created_at": (
                        message.created_at.isoformat()
                        if message.created_at
                        else None
                    ),
                }
                for message in messages
            ]
        }

    except Exception as e:
        print("Chat history error:", repr(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to load chat history. Please try again."
        )

    finally:
        db.close()

@app.post("/api/quiz")
def generate_quiz(
    data: dict,
    current_student: dict = Depends(get_current_student)
):
    topic = data.get("topic", "Human Anatomy")
    difficulty = data.get("difficulty", "undergraduate")
    number = data.get("number", 10)
    mode = data.get("mode", "practice")

    if mode not in ("practice", "test"):
        raise HTTPException(
            status_code=400,
            detail="Mode must be 'practice' or 'test'."
        )

    if not isinstance(topic, str) or not topic.strip() or len(topic) > 120:
        raise HTTPException(
            status_code=400,
            detail="Topic must contain 1–120 characters."
        )

    if not isinstance(difficulty, str) or not difficulty.strip() or len(difficulty) > 40:
        raise HTTPException(
            status_code=400,
            detail="Difficulty must contain 1–40 characters."
        )

    if isinstance(number, bool) or not isinstance(number, int) or not 1 <= number <= 20:
        raise HTTPException(
            status_code=400,
            detail="Question count must be an integer between 1 and 20."
        )

    topic = topic.strip()
    difficulty = difficulty.strip()

    prompt = f"""
Generate {number} multiple-choice Human Anatomy questions.

Topic: {topic}
Level: {difficulty}

Requirements:
- Each question must have exactly four options: A, B, C, D.
- Only one option must be correct.
- Questions should be academically accurate.
- Focus on undergraduate Human Anatomy.
- Include a short explanation for the correct answer.
- Return ONLY valid JSON.

Use this exact JSON format:

{{
  "questions": [
    {{
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "answer": 0,
      "explanation": "Short explanation"
    }}
  ]
}}

The answer must be the option index:
0 = A
1 = B
2 = C
3 = D
"""

    try:
        response = client.models.generate_content(
            model="gemini-3.6-flash",
            contents=prompt
        )

        import json

        quiz_text = response.text.strip()

        if quiz_text.startswith("```"):
            quiz_text = quiz_text.replace("```json", "").replace("```", "").strip()

        quiz = json.loads(quiz_text)

        questions = quiz.get("questions")

        if not isinstance(questions, list) or len(questions) != number:
            raise ValueError("Invalid quiz question count.")

        for question in questions:
            if (
                not isinstance(question, dict)
                or not isinstance(question.get("question"), str)
                or not isinstance(question.get("options"), list)
                or len(question["options"]) != 4
                or isinstance(question.get("answer"), bool)
                or not isinstance(question.get("answer"), int)
                or question["answer"] not in range(4)
                or not isinstance(question.get("explanation"), str)
            ):
                raise ValueError("Invalid quiz question format.")

        db = SessionLocal()

        try:
            student_id = current_student["id"]

            active_quiz = ActiveQuiz(
                student_id=student_id,
                topic=topic,
                difficulty=difficulty,
                mode=mode,
                questions_json=json.dumps(questions),
                submitted=0
            )

            db.add(active_quiz)
            db.commit()
            db.refresh(active_quiz)

            # Keep answer keys on the server until submission.
            public_questions = [
                {
                    "question": question["question"],
                    "options": question["options"]
                }
                for question in questions
            ]

            return {
                "quiz_id": active_quiz.id,
                "topic": topic,
                "difficulty": difficulty,
                "mode": mode,
                "questions": public_questions
            }

        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    except Exception as e:
        print("Quiz generation error:", e)
        raise HTTPException(
            status_code=503,
            detail="Quiz generation is temporarily unavailable. Please try again."
        )

@app.post("/api/quiz/submit")
def submit_quiz(
    data: dict,
    current_student: dict = Depends(get_current_student)
):
    import json

    db = SessionLocal()

    try:
        quiz_id = data.get("quiz_id")
        answers = data.get("answers")

        if (
            isinstance(quiz_id, bool)
            or not isinstance(quiz_id, int)
            or quiz_id < 1
        ):
            raise HTTPException(status_code=400, detail="Invalid quiz ID.")

        if not isinstance(answers, list):
            raise HTTPException(status_code=400, detail="Answers must be a list.")

        active_quiz = db.query(ActiveQuiz).filter(
            ActiveQuiz.id == quiz_id,
            ActiveQuiz.student_id == current_student["id"]
        ).first()

        if active_quiz is None:
            raise HTTPException(status_code=404, detail="Quiz not found.")

        if active_quiz.submitted:
            raise HTTPException(status_code=409, detail="This quiz has already been submitted.")

        questions = json.loads(active_quiz.questions_json)

        if len(answers) != len(questions):
            raise HTTPException(
                status_code=400,
                detail="Submit one answer for every question."
            )

        if any(
            isinstance(answer, bool)
            or not isinstance(answer, int)
            or answer not in range(4)
            for answer in answers
        ):
            raise HTTPException(
                status_code=400,
                detail="Each answer must be an option index from 0 to 3."
            )

        correct = sum(
            answer == question["answer"]
            for answer, question in zip(answers, questions)
        )

        total = len(questions)
        percentage = round((correct / total) * 100)

        result = QuizResult(
            student_id=current_student["id"],
            topic=active_quiz.topic,
            difficulty=active_quiz.difficulty,
            mode=active_quiz.mode,
            total_questions=total,
            correct_answers=correct,
            score_percentage=percentage,
            answers_json=json.dumps(answers)
        )

        active_quiz.submitted = 1
        db.add(result)
        db.commit()
        db.refresh(result)

        review = [
            {
                "question": question["question"],
                "options": question["options"],
                "your_answer": answer,
                "correct_answer": question["answer"],
                "explanation": question["explanation"],
                "is_correct": answer == question["answer"]
            }
            for answer, question in zip(answers, questions)
        ]

        return {
            "message": "Quiz submitted successfully.",
            "result": {
                "id": result.id,
                "topic": result.topic,
                "mode": result.mode,
                "total_questions": total,
                "correct_answers": correct,
                "score_percentage": percentage,
                "created_at": result.created_at.isoformat()
            },
            "review": review
        }

    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        print("Quiz submission error:", repr(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to submit quiz."
        )
    finally:
        db.close()

@app.get("/api/quiz/results")
def get_quiz_results(
    current_student: dict = Depends(get_current_student)
):
    db = SessionLocal()

    try:
        student_id = (
            current_student.get("id")
            if isinstance(current_student, dict)
            else current_student.id
        )

        results = (
            db.query(QuizResult)
            .filter(QuizResult.student_id == student_id)
            .order_by(QuizResult.created_at.desc())
            .limit(100)
            .all()
        )

        return {
            "results": [
                {
                    "id": result.id,
                    "topic": result.topic,
                    "difficulty": result.difficulty,
                    "mode": result.mode,
                    "total_questions": result.total_questions,
                    "correct_answers": result.correct_answers,
                    "score_percentage": result.score_percentage,
                    "created_at": result.created_at.isoformat()
                }
                for result in results
            ]
        }

    except Exception as e:
        print("Quiz history error:", repr(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to load quiz history."
        )
    finally:
        db.close()

# Serve frontend
frontend_path = Path(__file__).resolve().parent.parent / "frontend"

app.mount(
    "/",
    StaticFiles(directory=frontend_path, html=True),
    name="frontend"
)