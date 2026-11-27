import unittest
from unittest.mock import Mock, patch

import numpy as np

from .rag import ask_llm, is_code_generation_request, is_greeting, retrieve


class GreetingTests(unittest.TestCase):
    def test_recognizes_standalone_greetings(self):
        for greeting in ("hi", "Hi ", "hello there!", "good morning josh"):
            with self.subTest(greeting=greeting):
                self.assertTrue(is_greeting(greeting))

    def test_does_not_treat_a_question_as_a_greeting(self):
        self.assertFalse(is_greeting("Hi, what is Madhav's CGPA?"))

    def test_detects_general_code_generation_but_not_project_questions(self):
        self.assertTrue(is_code_generation_request("write me a python code for print hello"))
        self.assertFalse(
            is_code_generation_request("What projects has Madhav built with Python?")
        )


class RetrievalTests(unittest.TestCase):
    def test_exact_profile_terms_can_outrank_a_semantically_similar_chunk(self):
        class FakeModel:
            def encode(self, *_args, **_kwargs):
                return np.array([1.0, 0.0])

        chunks = [
            {
                "section": "PROFILE GAPS — INFORMATION TO ADD LATER",
                "text": "Madhav's current CGPA needs confirmation.",
            },
            {"section": "Introduction", "text": "Madhav is an aspiring engineer."},
            {"section": "Education", "text": "Madhav's CGPA is 7.5."},
        ]
        embeddings = np.array(
            [[0.99, 0.1], [0.78, 0.625], [0.55, 0.835]]
        )

        with patch(
            "backend.rag._knowledge_index",
            return_value=(FakeModel(), chunks, embeddings),
        ):
            result = retrieve("what is Madhav's CGPA", top_k=1)

        self.assertEqual(result[0]["section"], "Education")


class ScopePromptTests(unittest.TestCase):
    def test_llm_prompt_restricts_answers_to_madhavs_profile(self):
        client = Mock()
        client.chat.completions.create.return_value.choices = [
            Mock(message=Mock(content="I can help with Madhav's profile."))
        ]

        with (
            patch.dict("os.environ", {"GROQ_API_KEY": "test-key"}),
            patch("backend.rag.Groq", return_value=client),
        ):
            history = [
                {"role": "user", "content": "Tell me about Madhav's projects."},
                {"role": "assistant", "content": "He built two projects."},
            ]
            ask_llm("Which one uses TF-IDF?", "Profile context.", history)

        messages = client.chat.completions.create.call_args.kwargs["messages"]
        system_prompt = messages[0]["content"]
        self.assertIn("stay strictly within this scope", system_prompt)
        self.assertIn("Do not perform unrelated tasks", system_prompt)
        self.assertEqual(messages[1:3], history)
        self.assertEqual(
            messages[-1],
            {"role": "user", "content": "Which one uses TF-IDF?"},
        )


if __name__ == "__main__":
    unittest.main()
