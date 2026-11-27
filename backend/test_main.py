import unittest
from unittest.mock import patch

from pydantic import ValidationError

from .main import ChatMessage, ChatRequest, chat


class ChatGreetingTests(unittest.TestCase):
    def test_greeting_returns_a_professional_welcome_without_retrieval(self):
        with (
            patch("backend.main.retrieve") as retrieve,
            patch("backend.main.ask_llm") as ask_llm,
        ):
            response = chat(ChatRequest(question="hi"))

        self.assertIn("I'm JOSH", response["answer"])
        self.assertEqual(response["sources"], [])
        retrieve.assert_not_called()
        ask_llm.assert_not_called()

    def test_general_code_request_is_declined_without_calling_the_llm(self):
        with (
            patch("backend.main.retrieve") as retrieve,
            patch("backend.main.ask_llm") as ask_llm,
        ):
            response = chat(
                ChatRequest(question="write me a python code for print hello")
            )

        self.assertIn("can't write general-purpose code", response["answer"])
        self.assertEqual(response["sources"], [])
        retrieve.assert_not_called()
        ask_llm.assert_not_called()

    def test_follow_up_context_is_used_for_retrieval_and_generation(self):
        history = [
            {"role": "user", "content": "Tell me about Madhav's projects."},
            {
                "role": "assistant",
                "content": "He built a movie recommender and a resume analyzer.",
            },
        ]
        question = "Which one uses TF-IDF?"
        with (
            patch(
                "backend.main.retrieve",
                return_value=[
                    {
                        "section": "Projects",
                        "text": "The movie recommender uses TF-IDF.",
                    }
                ],
            ) as retrieve,
            patch("backend.main.ask_llm", return_value="The movie recommender.") as ask_llm,
        ):
            response = chat(ChatRequest(question=question, history=history))

        retrieval_query = (
            "user: Tell me about Madhav's projects.\n"
            "assistant: He built a movie recommender and a resume analyzer.\n"
            "user: Which one uses TF-IDF?"
        )
        retrieve.assert_called_once_with(retrieval_query, top_k=4)
        ask_llm.assert_called_once_with(
            question,
            "The movie recommender uses TF-IDF.",
            history,
        )
        self.assertEqual(response["answer"], "The movie recommender.")

    def test_history_is_limited_to_twelve_messages(self):
        history = [
            ChatMessage(role="user", content=f"Question {index}")
            for index in range(13)
        ]
        with self.assertRaises(ValidationError):
            ChatRequest(question="Follow-up", history=history)

    def test_history_accepts_detailed_answers_up_to_four_thousand_characters(self):
        detailed_answer = "x" * 3000
        request = ChatRequest(
            question="Follow-up",
            history=[{"role": "assistant", "content": detailed_answer}],
        )

        self.assertEqual(request.history[0].content, detailed_answer)


if __name__ == "__main__":
    unittest.main()
