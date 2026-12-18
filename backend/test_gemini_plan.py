from gemini import explain_plan_change, guess_and_save_foods


if __name__ == "__main__":
    try:
        food_results = guess_and_save_foods(["cooked white rice", "boiled chicken breast"])
        print("Food estimates:")
        for result in food_results:
            print(result)
    except Exception as error:
        print(f"Food estimates failed: {error}")

    explanation = explain_plan_change("Raise the weekly budget by 50 pesos.")
    print("Plan change explanation:")
    print(explanation)
